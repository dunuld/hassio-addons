import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  VacationAccount,
  VacationCarryover,
  VacationEntitlement,
} from '../../shared/api-types.js';
import { createApp } from '../src/app.js';
import { openDatabase, type Database } from '../src/db/database.js';

// „Heute“ ist Mittwoch, 11.11.2026, 10:00 Uhr
const NOW = new Date(2026, 10, 11, 10, 0);

let db: Database;
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  db = openDatabase(':memory:');
  app = createApp(db, { now: () => NOW });
});
afterEach(() => db.close());

function as(user: string) {
  const set = <T extends request.Test>(t: T) =>
    t.set('X-Remote-User-Id', user).set('X-Remote-User-Display-Name', `Name ${user}`);
  const agent = request(app);
  return {
    get: (url: string) => set(agent.get(url)),
    post: (url: string, body: object = {}) => set(agent.post(url)).send(body),
    put: (url: string, body: object) => set(agent.put(url)).send(body),
    patch: (url: string, body: object) => set(agent.patch(url)).send(body),
    delete: (url: string) => set(agent.delete(url)),
  };
}

async function setup(user = 'alice', extra: object = {}) {
  await as(user)
    .post('/api/me', {
      region: 'BY',
      trackingStart: '2026-11-02',
      openingBalanceMinutes: 0,
      autoBreak: true,
      defaultLocation: 'office',
      weeklyMinutes: 2400,
      workdays: ['mon', 'tue', 'wed', 'thu', 'fri'],
      ...extra,
    })
    .expect(201);
}

const account = async (query = '', user = 'alice') =>
  (await as(user).get(`/api/me/vacation${query}`).expect(200)).body as VacationAccount;

async function vacation(...dates: string[]) {
  for (const date of dates)
    await as('alice').patch(`/api/days/${date}`, { dayType: 'vacation' }).expect(200);
}

describe('Urlaubskonto', () => {
  it('ist ohne Anspruch leer und verlangt die Einrichtung', async () => {
    await as('alice').get('/api/me/vacation').expect(409);
    await setup();
    expect(await account()).toEqual({
      year: 2026,
      asOf: '2026-11-11',
      entitlementDays: 0,
      openingFrom: null,
      carryoverDays: 0,
      carryoverExpiresOn: null,
      carryoverExpiredDays: 0,
      carryoverOpenDays: 0,
      takenDays: 0,
      plannedDays: 0,
      remainingDays: 0,
    });
  });

  it('beginnt im Startjahr mit dem Resturlaub aus der Einrichtung, danach mit dem Jahresurlaub', async () => {
    await setup('alice', { openingVacationDays: 7.5, vacationDaysPerYear: 30 });
    expect((await as('alice').get('/api/me')).body.user.openingVacationDays).toBe(7.5);
    // Vor dem Start (02.11.) bereits abgezogen; danach: genommen, geplant
    await vacation('2026-10-30', '2026-11-02', '2026-12-21');
    expect(await account()).toMatchObject({
      entitlementDays: 7.5,
      openingFrom: '2026-11-02',
      takenDays: 1,
      plannedDays: 1,
      remainingDays: 5.5,
    });
    expect(await account('?year=2027')).toMatchObject({
      entitlementDays: 30,
      openingFrom: null,
      carryoverDays: 5.5,
      remainingDays: 35.5,
    });

    // Ein separat erfasster Übertrag kommt hinzu.
    await as('alice').put('/api/me/vacation/carryovers/2026', { days: 2, expiresOn: null });
    expect((await account()).remainingDays).toBe(7.5);

    // Andere Einstellungen lassen den Resturlaub unverändert; 0 ist ein gültiger Wert.
    await as('alice').patch('/api/me', { autoBreak: false }).expect(200);
    expect((await account()).entitlementDays).toBe(7.5);
    await as('alice').patch('/api/me', { openingVacationDays: 0 }).expect(200);
    expect(await account()).toMatchObject({ entitlementDays: 0, openingFrom: '2026-11-02' });

    // Entfernt: wieder voller Jahresurlaub mit allen Urlaubstagen des Jahres
    await as('alice').patch('/api/me', { openingVacationDays: null }).expect(200);
    expect(await account()).toMatchObject({
      entitlementDays: 30,
      openingFrom: null,
      remainingDays: 29,
    });
    await as('alice').patch('/api/me', { openingVacationDays: 1.3 }).expect(400);
    await as('alice').patch('/api/me', { openingVacationDays: -1 }).expect(400);
  });

  it('übernimmt nicht genommenen Urlaub ins Folgejahr, ohne Angabe ohne Verfall', async () => {
    await setup('alice', { openingVacationDays: 5, vacationDaysPerYear: 30 });
    await vacation('2026-11-10', '2027-02-01', '2027-06-01');
    expect(await account('?year=2027')).toMatchObject({
      entitlementDays: 30,
      carryoverDays: 4,
      carryoverExpiresOn: null,
      remainingDays: 32,
    });
    // Reste summieren sich über mehrere Jahre.
    expect(await account('?year=2028')).toMatchObject({ carryoverDays: 32, remainingDays: 62 });
    // Jahre vor dem Start liefern keinen Übertrag.
    expect((await account()).carryoverDays).toBe(0);
    expect((await account('?year=2025')).carryoverDays).toBe(0);

    // Mit Verfall: 2027 wird nur der Februar-Tag aus dem Übertrag genommen, 3 Tage verfallen.
    await as('alice').patch('/api/me', { carryoverExpiry: '03-31' }).expect(200);
    expect(await account('?year=2027')).toMatchObject({
      carryoverDays: 4,
      carryoverExpiresOn: '2027-03-31',
      carryoverOpenDays: 3,
      carryoverExpiredDays: 0,
    });
    expect(await account('?year=2028')).toMatchObject({
      carryoverDays: 29,
      carryoverExpiresOn: '2028-03-31',
    });

    // Ein eingetragener Übertrag ersetzt den automatischen, auch als Basis für später.
    await as('alice').put('/api/me/vacation/carryovers/2027', { days: 1, expiresOn: null });
    expect((await account('?year=2027')).carryoverDays).toBe(1);
    expect((await account('?year=2028')).carryoverDays).toBe(29); // 30 + 1 − 2
    await as('alice').put('/api/me/vacation/carryovers/2027', { days: 0, expiresOn: null });
    expect((await account('?year=2027')).carryoverDays).toBe(0);

    for (const carryoverExpiry of ['02-29', '13-01', '31.03.', 5])
      await as('alice').patch('/api/me', { carryoverExpiry }).expect(400);
    await as('alice').patch('/api/me', { carryoverExpiry: null }).expect(200);
    expect((await account('?year=2028')).carryoverExpiresOn).toBeNull();
  });

  it('übernimmt zu viel genommenen Urlaub nicht als Minus', async () => {
    await setup('alice', { openingVacationDays: 0, vacationDaysPerYear: 30 });
    await vacation('2026-11-10');
    expect((await account()).remainingDays).toBe(-1);
    expect(await account('?year=2027')).toMatchObject({ carryoverDays: 0, remainingDays: 30 });
  });

  it('zählt genommene und geplante Urlaubstage, aber nicht arbeitsfreie Tage und Feiertage', async () => {
    await setup();
    const list = (
      await as('alice')
        .post('/api/me/vacation/entitlements', { validFrom: '2026-01-01', daysPerYear: 30 })
        .expect(201)
    ).body as VacationEntitlement[];
    expect(list).toEqual([{ id: expect.any(Number), validFrom: '2026-01-01', daysPerYear: 30 }]);
    const carry = (
      await as('alice')
        .put('/api/me/vacation/carryovers/2026', { days: 5, expiresOn: '2026-03-31' })
        .expect(200)
    ).body as VacationCarryover[];
    expect(carry).toEqual([{ year: 2026, days: 5, expiresOn: '2026-03-31' }]);

    await vacation(
      '2026-03-30', // Mo, vor „Zeiterfassung ab“ – zählt trotzdem (erstes Modell)
      '2026-03-31', // Di
      '2026-04-01', // Mi, nach dem Verfall → Jahresanspruch
      '2026-11-07', // Sa – arbeitsfrei, zählt nicht
      '2026-11-11', // Mi = heute → genommen
      '2026-12-21', // Mo → geplant
      '2026-12-25', // Fr, 1. Weihnachtstag – zählt nicht
    );
    expect(await account()).toMatchObject({
      entitlementDays: 30,
      carryoverDays: 5,
      carryoverExpiresOn: '2026-03-31',
      carryoverExpiredDays: 3,
      carryoverOpenDays: 0,
      takenDays: 4,
      plannedDays: 1,
      remainingDays: 27, // 30 + 5 − 3 − 4 − 1
    });

    // Ohne Verfallsdatum bleibt der Übertrag erhalten.
    await as('alice').put('/api/me/vacation/carryovers/2026', { days: 5, expiresOn: null });
    expect(await account('?year=2026')).toMatchObject({
      carryoverExpiredDays: 0,
      carryoverOpenDays: 0, // alle 5 Urlaubstage aus dem Übertrag
      remainingDays: 30,
    });

    // Tagesart zurück auf automatisch → zählt nicht mehr
    await as('alice').patch('/api/days/2026-12-21', { dayType: null }).expect(200);
    expect((await account()).plannedDays).toBe(0);
  });

  it('rechnet Änderungen „gültig ab“ anteilig nach Monaten und je Jahr', async () => {
    await setup();
    await as('alice')
      .post('/api/me/vacation/entitlements', { validFrom: '2026-01-01', daysPerYear: 30 })
      .expect(201);
    await as('alice')
      .post('/api/me/vacation/entitlements', { validFrom: '2027-07-01', daysPerYear: 20 })
      .expect(201);
    // Gleicher Stichtag überschreibt
    const list = (
      await as('alice')
        .post('/api/me/vacation/entitlements', { validFrom: '2027-07-01', daysPerYear: 24 })
        .expect(201)
    ).body as VacationEntitlement[];
    expect(list.map((e) => [e.validFrom, e.daysPerYear])).toEqual([
      ['2026-01-01', 30],
      ['2027-07-01', 24],
    ]);
    expect((await account('?year=2027')).entitlementDays).toBe(27); // 6 × 2,5 + 6 × 2
    expect((await account('?year=2028')).entitlementDays).toBe(24);
    expect((await account('?year=2025')).entitlementDays).toBe(0);

    await as('alice').delete(`/api/me/vacation/entitlements/${list[1]!.id}`).expect(204);
    await as('alice').delete(`/api/me/vacation/entitlements/${list[1]!.id}`).expect(404);
    expect((await account('?year=2027')).entitlementDays).toBe(30);
  });

  it('verwaltet Überträge je Jahr', async () => {
    await setup();
    await as('alice').put('/api/me/vacation/carryovers/2027', { days: 2.5 }).expect(200);
    await as('alice').put('/api/me/vacation/carryovers/2026', { days: 1, expiresOn: '' });
    const list = (await as('alice').get('/api/me/vacation/carryovers').expect(200))
      .body as VacationCarryover[];
    expect(list).toEqual([
      { year: 2026, days: 1, expiresOn: null },
      { year: 2027, days: 2.5, expiresOn: null },
    ]);
    expect((await account('?year=2027')).remainingDays).toBe(2.5);
    await as('alice').delete('/api/me/vacation/carryovers/2027').expect(204);
    await as('alice').delete('/api/me/vacation/carryovers/2027').expect(404);
    // Danach gilt wieder der automatische Übertrag (1 nicht genommener Tag aus 2026).
    expect((await account('?year=2027')).carryoverDays).toBe(1);
  });

  it('prüft Eingaben', async () => {
    await setup();
    const fail = async (res: request.Test, message: RegExp | string) => {
      expect((await res.expect(400)).body.error).toMatch(message);
    };
    await fail(as('alice').get('/api/me/vacation?year=abc'), /Jahr muss eine Ganzzahl/);
    await fail(
      as('alice').post('/api/me/vacation/entitlements', {
        validFrom: '2026-01-01',
        daysPerYear: 30.3,
      }),
      /Jahresurlaub muss zwischen 0 und 366 liegen/,
    );
    await fail(
      as('alice').post('/api/me/vacation/entitlements', { validFrom: 'x', daysPerYear: 30 }),
      /Gültig ab ungültig/,
    );
    await fail(
      as('alice').put('/api/me/vacation/carryovers/2026', { days: -1 }),
      /Übertrag muss zwischen 0 und 366 liegen/,
    );
    await fail(
      as('alice').put('/api/me/vacation/carryovers/2026', { days: 1, expiresOn: '2027-03-31' }),
      'Verfällt am muss im Jahr 2026 liegen',
    );
    await fail(as('alice').put('/api/me/vacation/carryovers/26', { days: 1 }), /Jahr/);
    await fail(as('alice').delete('/api/me/vacation/entitlements/x'), 'Ungültige ID');
  });

  it('trennt die Urlaubskonten der Benutzer', async () => {
    await setup('alice');
    await setup('bob');
    const [entitlement] = (
      await as('alice')
        .post('/api/me/vacation/entitlements', { validFrom: '2026-01-01', daysPerYear: 30 })
        .expect(201)
    ).body as VacationEntitlement[];
    await as('alice').put('/api/me/vacation/carryovers/2026', { days: 3 }).expect(200);
    await vacation('2026-11-12');

    expect(await account('', 'bob')).toMatchObject({ entitlementDays: 0, plannedDays: 0 });
    expect((await as('bob').get('/api/me/vacation/entitlements').expect(200)).body).toEqual([]);
    expect((await as('bob').get('/api/me/vacation/carryovers').expect(200)).body).toEqual([]);
    await as('bob').delete(`/api/me/vacation/entitlements/${entitlement!.id}`).expect(404);
    expect(await account()).toMatchObject({ entitlementDays: 30, remainingDays: 32 });
  });
});
