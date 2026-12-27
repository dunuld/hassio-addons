import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase, type Database } from '../src/db/database.js';
import {
  HomeAssistantClient,
  HomeAssistantSync,
  sensorStates,
  type FetchFn,
} from '../src/home-assistant.js';
import { monthEnd } from '../src/month.js';
import { accountId, categoryId, insertTransactions } from './helpers.js';

let db: Database;

beforeEach(() => {
  db = openDatabase(':memory:');
});

afterEach(() => {
  if (db.isOpen) db.close();
});

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status });

function setClosing(iban: string, year: number, month: number, cents: number): void {
  db.prepare(
    `UPDATE statements SET closing_cents = ?
      WHERE account_id = ? AND year = ? AND month = ?`,
  ).run(cents, accountId(db, iban), year, month);
}

/** Zwei Monate auf einem Girokonto, ein Monat auf einem Extra-Konto (nicht in „Alle Konten“). */
function seed(): void {
  const food = categoryId(db, 'Lebensmittel & Einkäufe');
  const income = categoryId(db, 'Einnahmen');
  insertTransactions(db, [{ date: '2026-10-05', amountCents: -1000, categoryId: food }], 'DE11');
  insertTransactions(
    db,
    [
      { date: '2026-11-01', amountCents: 250000, categoryId: income },
      { date: '2026-11-03', amountCents: -4250, categoryId: food },
      { date: '2026-11-04', amountCents: 500, categoryId: food },
    ],
    'DE11',
  );
  setClosing('DE11', 2026, 10, 100000);
  setClosing('DE11', 2026, 11, 345678);
  accountId(db, 'DE22', false);
  insertTransactions(db, [{ date: '2026-12-02', amountCents: -999, categoryId: food }], 'DE22');
  setClosing('DE22', 2026, 12, 5000);
  db.prepare("UPDATE accounts SET name = 'Girokonto' WHERE iban = 'DE11'").run();
}

describe('monthEnd', () => {
  it('liefert den letzten Tag des Monats', () => {
    expect(monthEnd(2026, 2)).toBe('2026-02-28');
    expect(monthEnd(2028, 2)).toBe('2028-02-29');
    expect(monthEnd(2026, 12)).toBe('2026-12-31');
  });
});

describe('sensorStates', () => {
  it('liefert ohne Auszüge keine Sensoren', () => {
    expect(sensorStates(db)).toEqual([]);
  });

  it('meldet den jüngsten Monat der Konten in „Alle Konten“ und den Kontostand je Konto', () => {
    seed();
    const states = new Map(sensorStates(db).map((s) => [s.entity, s]));
    expect([...states.keys()]).toEqual([
      'sensor.haushaltsbuch_ausgaben_monat',
      'sensor.haushaltsbuch_einnahmen_monat',
      'sensor.haushaltsbuch_saldo_monat',
      'sensor.haushaltsbuch_kontostand_de11',
      'sensor.haushaltsbuch_kontostand_de22',
    ]);
    expect(states.get('sensor.haushaltsbuch_ausgaben_monat')).toEqual({
      entity: 'sensor.haushaltsbuch_ausgaben_monat',
      state: 37.5,
      attributes: {
        friendly_name: 'Haushaltsbuch Ausgaben im Monat',
        unit_of_measurement: '€',
        device_class: 'monetary',
        icon: 'mdi:cash-minus',
        monat: '2026-11',
      },
    });
    expect(states.get('sensor.haushaltsbuch_einnahmen_monat')?.state).toBe(2500);
    expect(states.get('sensor.haushaltsbuch_saldo_monat')?.state).toBe(2462.5);
    expect(states.get('sensor.haushaltsbuch_kontostand_de11')).toMatchObject({
      state: 3456.78,
      attributes: {
        friendly_name: 'Haushaltsbuch Kontostand Girokonto',
        stand: '2026-11-30',
        iban: 'DE11',
      },
    });
    expect(states.get('sensor.haushaltsbuch_kontostand_de22')).toMatchObject({
      state: 50,
      attributes: { stand: '2026-12-31' },
    });
  });

  it('nutzt die ganze IBAN, wenn die letzten vier Ziffern doppelt vorkommen', () => {
    insertTransactions(db, [{ date: '2026-11-01', amountCents: -1 }], 'DE01 1234');
    insertTransactions(db, [{ date: '2026-11-01', amountCents: -1 }], 'DE02 1234');
    const entities = sensorStates(db).map((s) => s.entity);
    expect(entities).toContain('sensor.haushaltsbuch_kontostand_de011234');
    expect(entities).toContain('sensor.haushaltsbuch_kontostand_de021234');
  });
});

describe('HomeAssistantClient', () => {
  it('sendet Zustand, Attribute und Token', async () => {
    const fetchFn = vi.fn<FetchFn>(async () => json({}));
    const client = new HomeAssistantClient('geheim', 'http://ha/api', fetchFn);
    await client.setState('sensor.x', 1.5, { a: 1 });
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe('http://ha/api/states/sensor.x');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ state: 1.5, attributes: { a: 1 } });
    expect((init!.headers as Record<string, string>)['Authorization']).toBe('Bearer geheim');
  });

  it('meldet Fehler, akzeptiert beim Entfernen aber fehlende Entitäten', async () => {
    const responses = [json({}, 401), json({}, 404), json({}, 500)];
    const client = new HomeAssistantClient('t', 'http://ha', async () => responses.shift()!);
    await expect(client.setState('sensor.x', 1, {})).rejects.toThrow(/401/);
    await expect(client.removeState('sensor.x')).resolves.toBeUndefined();
    await expect(client.removeState('sensor.x')).rejects.toThrow(/500/);
  });
});

describe('HomeAssistantSync', () => {
  function fakeHa() {
    const states = new Map<string, { state: number; attributes: Record<string, unknown> }>();
    const fetchFn: FetchFn = async (url, init) => {
      const entity = String(url).split('/').at(-1)!;
      if (init?.method === 'DELETE') {
        const existed = states.delete(entity);
        return json({}, existed ? 200 : 404);
      }
      states.set(entity, JSON.parse(String(init?.body)));
      return json({});
    };
    return { states, client: new HomeAssistantClient('t', 'http://ha', fetchFn) };
  }

  it('veröffentlicht alle Sensoren und entfernt die eines gelöschten Kontos', async () => {
    seed();
    const ha = fakeHa();
    const sync = new HomeAssistantSync(db, ha.client);

    await sync.publish();
    expect(ha.states.size).toBe(5);
    expect(ha.states.get('sensor.haushaltsbuch_saldo_monat')?.state).toBe(2462.5);

    db.prepare("DELETE FROM accounts WHERE iban = 'DE22'").run();
    await sync.publish();
    expect(ha.states.has('sensor.haushaltsbuch_kontostand_de22')).toBe(false);
    expect(ha.states.size).toBe(4);
  });

  it('bündelt Aufrufe während eines Laufs und protokolliert Fehler', async () => {
    seed();
    const log = vi.fn();
    let calls = 0;
    const client = new HomeAssistantClient('t', 'http://ha', async () => {
      calls++;
      return json({}, 500);
    });
    const sync = new HomeAssistantSync(db, client, { log });
    await Promise.all([sync.publish(), sync.publish(), sync.publish()]);
    // Erster Lauf + ein gebündelter zweiter, jeweils Abbruch beim ersten Fehler
    expect(calls).toBe(2);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/Sensoren konnten nicht/));
  });
});

describe('Änderungs-Hook der API', () => {
  it('meldet erfolgreiche Änderungen, aber keine Lesezugriffe oder Fehler', async () => {
    const onChange = vi.fn();
    const app = createApp(db, { onChange });
    await request(app).get('/api/categories').expect(200);
    await request(app).post('/api/categories').send({ name: '' }).expect(400);
    expect(onChange).not.toHaveBeenCalled();
    await request(app).post('/api/rules/reapply').expect(200);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe('Konfiguration der Sensoren', () => {
  it('meldet Sensoren nur mit Supervisor-Token und solange die Option nicht aus ist', () => {
    expect(loadConfig({}, {}).publishSensors).toBe(false);
    expect(loadConfig({ SUPERVISOR_TOKEN: 'x' }, {}).publishSensors).toBe(true);
    expect(loadConfig({ SUPERVISOR_TOKEN: 'x' }, { publish_sensors: false }).publishSensors).toBe(
      false,
    );
    expect(loadConfig({ SUPERVISOR_TOKEN: ' ' }, { publish_sensors: true }).supervisorToken).toBe(
      null,
    );
  });
});
