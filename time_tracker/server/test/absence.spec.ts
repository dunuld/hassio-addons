import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  AbsencePreview,
  DayDetail,
  Project,
  SummaryResponse,
  VacationAccount,
  WorkPackage,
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
    patch: (url: string, body: object) => set(agent.patch(url)).send(body),
  };
}

async function setup(user = 'alice') {
  await as(user)
    .post('/api/me', {
      region: 'BY',
      trackingStart: '2026-11-02',
      openingBalanceMinutes: 0,
      autoBreak: true,
      defaultLocation: 'office',
      weeklyMinutes: 2400,
      workdays: ['mon', 'tue', 'wed', 'thu', 'fri'],
    })
    .expect(201);
}

const preview = async (body: object, user = 'alice') =>
  (await as(user).post('/api/absences/preview', body).expect(200)).body as AbsencePreview;

const day = async (date: string, user = 'alice') =>
  (await as(user).get(`/api/days/${date}`).expect(200)).body as DayDetail;

describe('Abwesenheit für einen Zeitraum', () => {
  it('belegt nur Arbeitstage – ohne Wochenenden und Feiertage – und ändert in der Vorschau nichts', async () => {
    await setup();
    const p = await preview({ from: '2026-12-21', to: '2027-01-03', dayType: 'vacation' });
    expect(p).toEqual({
      from: '2026-12-21',
      to: '2027-01-03',
      dayType: 'vacation',
      halfDay: false,
      // 25./26.12. und 1.1. sind Feiertage, 26./27.12. und 2./3.1. Wochenende
      days: [
        '2026-12-21',
        '2026-12-22',
        '2026-12-23',
        '2026-12-24',
        '2026-12-28',
        '2026-12-29',
        '2026-12-30',
        '2026-12-31',
      ],
      conflicts: [],
    });
    expect((await day('2026-12-21')).dayType).toBe('work');
  });

  it('lässt Tage vor dem Startdatum und arbeitsfreie Tage laut Modell aus', async () => {
    await setup();
    await as('alice')
      .post('/api/me/schedules', {
        validFrom: '2026-11-09',
        weeklyMinutes: 1920,
        workdays: ['mon', 'tue', 'wed', 'thu'],
      })
      .expect(201);
    const p = await preview({ from: '2026-10-29', to: '2026-11-15', dayType: 'sick' });
    expect(p.days).toEqual([
      '2026-11-02',
      '2026-11-03',
      '2026-11-04',
      '2026-11-05',
      '2026-11-06',
      '2026-11-09',
      '2026-11-10',
      '2026-11-11',
      '2026-11-12',
    ]);
  });

  it('trägt die Tagesart ein, behält Ort und Notiz und zählt den Urlaub', async () => {
    await setup();
    await as('alice').patch('/api/days/2026-11-23', { location: 'home', note: 'Arzt' }).expect(200);
    await as('alice')
      .post('/api/me/vacation/entitlements', { validFrom: '2026-01-01', daysPerYear: 30 })
      .expect(201);

    const result = (
      await as('alice')
        .post('/api/absences', { from: '2026-11-21', to: '2026-11-29', dayType: 'vacation' })
        .expect(200)
    ).body as AbsencePreview;
    expect(result.days).toHaveLength(5);

    const summary = (
      await as('alice').get('/api/summary?from=2026-11-21&to=2026-11-29').expect(200)
    ).body as SummaryResponse;
    expect(summary.days.map((d) => [d.date, d.dayType, d.dayTypeManual])).toEqual([
      ['2026-11-21', 'work', false],
      ['2026-11-22', 'work', false],
      ['2026-11-23', 'vacation', true],
      ['2026-11-24', 'vacation', true],
      ['2026-11-25', 'vacation', true],
      ['2026-11-26', 'vacation', true],
      ['2026-11-27', 'vacation', true],
      ['2026-11-28', 'work', false],
      ['2026-11-29', 'work', false],
    ]);
    expect(summary.totals.targetMinutes).toBe(0);
    expect(await day('2026-11-23')).toMatchObject({ location: 'home', note: 'Arzt' });
    const account = (await as('alice').get('/api/me/vacation').expect(200)).body as VacationAccount;
    expect(account.plannedDays).toBe(5);
  });

  it('überschreibt Tage mit Stempeln oder Buchungen nur nach Bestätigung', async () => {
    await setup();
    await setup('bob');
    await as('alice')
      .post('/api/days/2026-11-03/stamps', { start: '08:00', end: '12:00' })
      .expect(201);
    await as('bob').post('/api/days/2026-11-04/stamps', { start: '08:00', end: '12:00' });
    const project = (await as('alice').post('/api/projects', { name: 'P' }).expect(201))
      .body as Project;
    const pkg = (
      await as('alice').post(`/api/projects/${project.id}/packages`, { name: 'WP' }).expect(201)
    ).body as WorkPackage;
    await as('alice')
      .post('/api/days/2026-11-05/bookings', { workPackageId: pkg.id, quarters: 4 })
      .expect(201);
    // Samstag: kein Arbeitstag, bleibt unverändert
    await as('alice')
      .post('/api/days/2026-11-07/stamps', { start: '09:00', end: '10:00' })
      .expect(201);

    const body = { from: '2026-11-02', to: '2026-11-08', dayType: 'sick' };
    const p = await preview(body);
    expect(p.days).toHaveLength(5);
    expect(p.conflicts).toEqual([
      {
        date: '2026-11-03',
        stamps: [{ id: expect.any(Number), start: '08:00', end: '12:00' }],
        bookedQuarters: 0,
      },
      { date: '2026-11-05', stamps: [], bookedQuarters: 4 },
    ]);

    const res = await as('alice').post('/api/absences', body).expect(409);
    expect(res.body).toEqual({
      error: '2 Tage haben bereits Stempel oder Buchungen – bitte das Überschreiben bestätigen',
      code: 'ABSENCE_CONFLICT',
    });
    expect((await day('2026-11-02')).dayType).toBe('work');
    expect((await day('2026-11-03')).stamps).toHaveLength(1);

    await as('alice')
      .post('/api/absences', { ...body, overwrite: true })
      .expect(200);
    const d3 = await day('2026-11-03');
    expect(d3).toMatchObject({ dayType: 'sick', stamps: [], bookings: [] });
    expect(await day('2026-11-05')).toMatchObject({ dayType: 'sick', bookings: [] });
    expect(await day('2026-11-07')).toMatchObject({ dayType: 'work' });
    expect((await day('2026-11-07')).stamps).toHaveLength(1);
    // Daten anderer Benutzer bleiben unberührt
    expect(await day('2026-11-04', 'bob')).toMatchObject({ dayType: 'work' });
    expect((await day('2026-11-04', 'bob')).stamps).toHaveLength(1);
  });

  it('trägt halbe Urlaubs- und Gleittage ein und behält Stempel und Buchungen', async () => {
    await setup();
    await as('alice')
      .post('/api/me/vacation/entitlements', { validFrom: '2026-01-01', daysPerYear: 30 })
      .expect(201);
    await as('alice')
      .post('/api/days/2026-11-03/stamps', { start: '08:00', end: '12:00' })
      .expect(201);

    const body = { from: '2026-11-02', to: '2026-11-04', dayType: 'vacation', halfDay: true };
    const p = await preview(body);
    expect(p).toMatchObject({ halfDay: true, conflicts: [] });
    expect(p.days).toHaveLength(3);
    await as('alice').post('/api/absences', body).expect(200);

    // Die andere Hälfte wird gearbeitet: halbes Soll, Stempel bleiben.
    const d3 = await day('2026-11-03');
    expect(d3).toMatchObject({ dayType: 'vacation', halfDay: true, targetMinutes: 240 });
    expect(d3.stamps).toHaveLength(1);
    expect(d3.diffMinutes).toBe(0);
    const account = (await as('alice').get('/api/me/vacation').expect(200)).body as VacationAccount;
    expect(account.takenDays).toBe(1.5);
    expect(account.remainingDays).toBe(28.5);

    // Ein ganzer Tag ersetzt den halben wieder.
    await as('alice')
      .post('/api/absences', { from: '2026-11-04', to: '2026-11-04', dayType: 'flex' })
      .expect(200);
    expect(await day('2026-11-04')).toMatchObject({
      dayType: 'flex',
      halfDay: false,
      targetMinutes: 480,
    });
    await as('alice')
      .post('/api/absences', { ...body, dayType: 'sick' })
      .expect(400)
      .expect((res) =>
        expect(res.body.error).toBe('Halbe Tage gibt es nur für Urlaub, Gleittag und Feiertag'),
      );
  });

  it('zählt Urlaub an halben Feiertagen (24.12./31.12.) mit 0,5', async () => {
    await setup();
    await as('alice')
      .post('/api/me/vacation/entitlements', { validFrom: '2026-01-01', daysPerYear: 30 })
      .expect(201);
    const body = { from: '2026-12-21', to: '2027-01-03', dayType: 'vacation' };
    await as('alice').post('/api/absences', body).expect(200);
    const planned = async () =>
      ((await as('alice').get('/api/me/vacation?year=2026').expect(200)).body as VacationAccount)
        .plannedDays;
    expect(await planned()).toBe(8);

    await as('alice').patch('/api/me', { halfHolidays: true }).expect(200);
    // 24.12. und 31.12. sind nur noch halbe Arbeitstage
    expect(await planned()).toBe(7);
    expect(await day('2026-12-24')).toMatchObject({
      dayType: 'vacation',
      holidayName: 'Heiligabend',
      halfHoliday: true,
      targetMinutes: 0,
    });
  });

  it('meldet einen einzelnen Konflikt in der Einzahl', async () => {
    await setup();
    await as('alice')
      .post('/api/days/2026-11-03/stamps', { start: '08:00', end: '12:00' })
      .expect(201);
    const res = await as('alice')
      .post('/api/absences', { from: '2026-11-03', to: '2026-11-03', dayType: 'flex' })
      .expect(409);
    expect(res.body.error).toBe(
      'Ein Tag hat bereits Stempel oder Buchungen – bitte das Überschreiben bestätigen',
    );
  });

  it('prüft die Eingaben', async () => {
    await as('alice')
      .post('/api/absences/preview', { from: '2026-11-02', to: '2026-11-03', dayType: 'sick' })
      .expect(409);
    await setup();
    const bad = async (body: object, error: string) =>
      expect((await as('alice').post('/api/absences', body).expect(400)).body.error).toBe(error);
    await bad({ to: '2026-11-03', dayType: 'sick' }, 'Von ungültig (erwartet JJJJ-MM-TT)');
    await bad(
      { from: '2026-11-03', to: 'x', dayType: 'sick' },
      'Bis ungültig (erwartet JJJJ-MM-TT)',
    );
    await bad(
      { from: '2026-11-03', to: '2026-11-02', dayType: 'sick' },
      'Bis muss am oder nach Von liegen',
    );
    await bad(
      { from: '2026-01-01', to: '2027-01-02', dayType: 'sick' },
      'Zeitraum darf höchstens 366 Tage lang sein',
    );
    await bad(
      { from: '2026-11-02', to: '2026-11-03', dayType: 'work' },
      'Tagesart muss Urlaub, Krank oder Gleittag sein',
    );
    await bad(
      { from: '2026-11-02', to: '2026-11-03', dayType: 'sick', overwrite: 'ja' },
      'overwrite muss true oder false sein',
    );
    // Ein ganzes Schaltjahr ist erlaubt
    expect(
      (await preview({ from: '2028-01-01', to: '2028-12-31', dayType: 'vacation' })).days.length,
    ).toBeGreaterThan(200);
  });
});
