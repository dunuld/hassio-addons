import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Balance, DayDetail, MeResponse } from '../../shared/api-types.js';
import { zonedClockTime, zonedIsoDate } from '../../shared/time-calc.js';
import { createApp } from '../src/app.js';
import { openDatabase, type Database } from '../src/db/database.js';
import { HolidayCalendar } from '../src/holidays.js';
import { TimeService } from '../src/services/time.service.js';
import {
  describeTimeZone,
  isValidTimeZone,
  resolveTimeZone,
  systemTimeZone,
  type FetchFn,
} from '../src/timezone.js';

const BERLIN = 'Europe/Berlin';
// 11.11.2026, 00:30 in Berlin (Winterzeit, UTC+1) – in UTC noch der 10.11., 23:30
const WINTER_AFTER_MIDNIGHT = new Date('2026-11-10T23:30:00Z');
// 15.07.2026, 00:15 in Berlin (Sommerzeit, UTC+2) – in UTC noch der 14.07., 22:15
const SUMMER_AFTER_MIDNIGHT = new Date('2026-07-14T22:15:00Z');

describe('zonedIsoDate / zonedClockTime', () => {
  it('rechnet kurz nach Mitternacht in Berlin mit dem lokalen Tag (Winterzeit)', () => {
    expect(zonedIsoDate(WINTER_AFTER_MIDNIGHT, BERLIN)).toBe('2026-11-11');
    expect(zonedClockTime(WINTER_AFTER_MIDNIGHT, BERLIN)).toBe('00:30');
    expect(zonedIsoDate(WINTER_AFTER_MIDNIGHT, 'UTC')).toBe('2026-11-10');
    expect(zonedClockTime(WINTER_AFTER_MIDNIGHT, 'UTC')).toBe('23:30');
  });

  it('berücksichtigt die Sommerzeit', () => {
    expect(zonedIsoDate(SUMMER_AFTER_MIDNIGHT, BERLIN)).toBe('2026-07-15');
    expect(zonedClockTime(SUMMER_AFTER_MIDNIGHT, BERLIN)).toBe('00:15');
  });

  it('springt bei der Zeitumstellung korrekt', () => {
    // 29.03.2026: 02:00 MEZ → 03:00 MESZ
    expect(zonedClockTime(new Date('2026-03-29T00:59:00Z'), BERLIN)).toBe('01:59');
    expect(zonedClockTime(new Date('2026-03-29T01:00:00Z'), BERLIN)).toBe('03:00');
    // 25.10.2026: 03:00 MESZ → 02:00 MEZ
    expect(zonedClockTime(new Date('2026-10-25T00:30:00Z'), BERLIN)).toBe('02:30');
    expect(zonedClockTime(new Date('2026-10-25T01:30:00Z'), BERLIN)).toBe('02:30');
  });

  it('liefert Mitternacht als 00:00 (nicht 24:00) und funktioniert westlich von UTC', () => {
    expect(zonedClockTime(new Date('2026-11-10T23:00:00Z'), BERLIN)).toBe('00:00');
    const ny = new Date('2026-11-11T03:00:00Z');
    expect(zonedIsoDate(ny, 'America/New_York')).toBe('2026-11-10');
    expect(zonedClockTime(ny, 'America/New_York')).toBe('22:00');
  });
});

describe('TimeService mit Zeitzone', () => {
  it('bestimmt „heute“ und „jetzt“ in der konfigurierten Zone', () => {
    const db = openDatabase(':memory:');
    const time = new TimeService(db, new HolidayCalendar(), () => WINTER_AFTER_MIDNIGHT, BERLIN);
    expect(time.today()).toBe('2026-11-11');
    expect(time.nowClock()).toBe('00:30');
    db.close();
  });

  it('nutzt ohne Angabe die Zeitzone der Laufzeit', () => {
    const db = openDatabase(':memory:');
    expect(new TimeService(db, new HolidayCalendar()).timeZone).toBe(systemTimeZone());
    db.close();
  });
});

describe('resolveTimeZone', () => {
  const log = vi.fn<(message: string) => void>();
  beforeEach(() => log.mockReset());

  const supervisor = (body: unknown, status = 200) =>
    vi.fn<FetchFn>(async () => new Response(JSON.stringify(body), { status }));

  it('liest die Zeitzone aus der Supervisor-API', async () => {
    const fetchFn = supervisor({ result: 'ok', data: { timezone: 'Europe/Vienna' } });
    const zone = await resolveTimeZone({
      env: { SUPERVISOR_TOKEN: 'geheim', TZ: 'UTC' },
      fetchFn,
      log,
    });
    expect(zone).toEqual({ timeZone: 'Europe/Vienna', source: 'supervisor' });
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe('http://supervisor/info');
    expect(init?.headers).toEqual({ Authorization: 'Bearer geheim' });
    expect(log).not.toHaveBeenCalled();
  });

  it('fällt bei Fehlern auf TZ zurück und loggt', async () => {
    const env = { SUPERVISOR_TOKEN: 'geheim', TZ: BERLIN };
    expect(await resolveTimeZone({ env, fetchFn: supervisor({}, 401), log })).toEqual({
      timeZone: BERLIN,
      source: 'TZ',
    });
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining('401'));

    const offline = vi.fn<FetchFn>(async () => {
      throw new TypeError('fetch failed');
    });
    expect(await resolveTimeZone({ env, fetchFn: offline, log })).toMatchObject({ source: 'TZ' });
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining('fetch failed'));

    const invalid = supervisor({ data: { timezone: 'Mond/Krater' } });
    expect(await resolveTimeZone({ env, fetchFn: invalid, log })).toMatchObject({ source: 'TZ' });
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining('Mond/Krater'));
  });

  it('fragt ohne SUPERVISOR_TOKEN nicht den Supervisor', async () => {
    const fetchFn = supervisor({});
    expect(await resolveTimeZone({ env: { TZ: BERLIN }, fetchFn, log })).toEqual({
      timeZone: BERLIN,
      source: 'TZ',
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('nutzt zuletzt die Zeitzone der Laufzeit', async () => {
    expect(await resolveTimeZone({ env: {}, log })).toEqual({
      timeZone: systemTimeZone(),
      source: 'system',
    });
    expect(await resolveTimeZone({ env: { TZ: 'Nirgendwo' }, log })).toMatchObject({
      source: 'system',
    });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('Nirgendwo'));
  });

  it('prüft Zeitzonen-Namen', () => {
    expect(isValidTimeZone(BERLIN)).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('')).toBe(false);
    expect(isValidTimeZone('Mond/Krater')).toBe(false);
  });

  it('beschreibt Zeitzone, Quelle und lokale Zeit für das Start-Log', () => {
    const line = describeTimeZone(
      { timeZone: BERLIN, source: 'supervisor' },
      WINTER_AFTER_MIDNIGHT,
    );
    expect(line).toContain('Zeitzone: Europe/Berlin (Quelle: Home Assistant)');
    expect(line).toContain('lokale Zeit: 2026-11-11 00:30');
  });
});

describe('API in fester Zeitzone (Europe/Berlin)', () => {
  let db: Database;
  let now: Date;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    db = openDatabase(':memory:');
    app = createApp(db, { now: () => now, timeZone: BERLIN });
  });
  afterEach(() => db.close());

  const as = (agent: request.Test) =>
    agent.set('X-Remote-User-Id', 'alice').set('X-Remote-User-Display-Name', 'Alice');

  async function setup(trackingStart: string) {
    await as(request(app).post('/api/me'))
      .send({
        region: 'BY',
        trackingStart,
        openingBalanceMinutes: 0,
        autoBreak: true,
        defaultLocation: 'office',
        weeklyMinutes: 2400,
        workdays: ['mon', 'tue', 'wed', 'thu', 'fri'],
      })
      .expect(201);
  }

  it('stempelt kurz nach Mitternacht auf den lokalen Tag (Winterzeit)', async () => {
    now = WINTER_AFTER_MIDNIGHT;
    await setup('2026-11-02');
    const me = (await as(request(app).get('/api/me'))).body as MeResponse;
    expect(me.today).toBe('2026-11-11');

    // Laufende Zeit eines Stempels von gestern 22:00 bis jetzt (00:30 lokal, nicht 23:30 UTC)
    await as(request(app).post('/api/days/2026-11-10/stamp')).send({ time: '22:00' }).expect(200);
    let yesterday = (await as(request(app).get('/api/days/2026-11-10'))).body as DayDetail;
    expect(yesterday).toMatchObject({ running: true });
    expect(yesterday.calc.grossMinutes).toBe(150);

    // GEHEN um 00:45 liegt lokal in der Zukunft, 00:20 in der Vergangenheit
    const future = await as(request(app).post('/api/days/2026-11-11/stamp'))
      .send({ time: '00:45' })
      .expect(400);
    expect(future.body.error).toContain('Zukunft');
    await as(request(app).post('/api/days/2026-11-11/stamp')).send({ time: '00:20' }).expect(200);
    yesterday = (await as(request(app).get('/api/days/2026-11-10'))).body as DayDetail;
    expect(yesterday.stamps.map((s) => `${s.start}-${s.end}`)).toEqual(['22:00-24:20']);

    // Saldo „bis gestern“ endet am lokalen Vortag
    const balance = (await as(request(app).get('/api/me/balance'))).body as Balance;
    expect(balance.asOf).toBe('2026-11-10');
  });

  it('rechnet die laufende Zeit über Mitternacht in Sommerzeit', async () => {
    now = new Date('2026-07-14T21:00:00Z'); // 23:00 Berlin
    await setup('2026-07-01');
    await as(request(app).post('/api/days/2026-07-14/stamp')).send({ time: '23:00' }).expect(200);

    now = SUMMER_AFTER_MIDNIGHT; // 00:15 Berlin am Folgetag
    const yesterday = (await as(request(app).get('/api/days/2026-07-14'))).body as DayDetail;
    expect(yesterday).toMatchObject({ running: true });
    expect(yesterday.calc.grossMinutes).toBe(75);
    const today = (await as(request(app).get('/api/days/2026-07-15'))).body as DayDetail;
    expect(today.previousDayOpen).toEqual({ date: '2026-07-14', start: '23:00' });
  });
});
