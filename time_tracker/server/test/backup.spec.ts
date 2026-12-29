import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  DayDetail,
  ImportResult,
  Project,
  UserExport,
  WorkPackage,
} from '../../shared/api-types.js';
import { addDays } from '../../shared/time-calc.js';
import { createApp } from '../src/app.js';
import { openDatabase, SCHEMA_VERSION, type Database } from '../src/db/database.js';

// „Heute“ ist Mittwoch, 11.11.2026, 10:00 Uhr
const NOW = new Date(2026, 10, 11, 10, 0);

let db: Database;
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  db = openDatabase(':memory:');
  app = createApp(db, { now: () => NOW, version: '9.9.9' });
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
    put: (url: string, body: object) => set(agent.put(url)).send(body),
  };
}

/** Alice mit Einstellungen, zwei Modellen, Tagen, Stempeln, Projekten und Buchungen. */
async function seedAlice(): Promise<void> {
  const alice = as('alice');
  await alice
    .post('/api/me', {
      region: 'BY',
      trackingStart: '2026-11-02',
      openingBalanceMinutes: 90,
      openingVacationDays: 12.5,
      carryoverExpiry: '03-31',
      autoBreak: false,
      defaultLocation: 'home',
      weeklyMinutes: 2400,
      workdays: ['mon', 'tue', 'wed', 'thu', 'fri'],
    })
    .expect(201);
  await alice
    .post('/api/me/schedules', {
      validFrom: '2027-01-01',
      weeklyMinutes: 1890,
      workdays: ['mon', 'tue', 'wed', 'thu'],
    })
    .expect(201);
  const project = (await alice.post('/api/projects', { code: 'P1', name: 'Alpha' }).expect(201))
    .body as Project;
  const pkg = (
    await alice
      .post(`/api/projects/${project.id}/packages`, {
        code: 'AP-1',
        name: 'Konzept',
        budgetQuarters: 40,
      })
      .expect(201)
  ).body as WorkPackage;
  const old = (
    await alice.post(`/api/projects/${project.id}/packages`, { name: 'Alt' }).expect(201)
  ).body as WorkPackage;
  await alice.post('/api/projects', { name: 'Ohne Code' }).expect(201);

  await alice.post('/api/days/2026-11-10/stamps', { start: '08:00', end: '12:00' }).expect(201);
  await alice.post('/api/days/2026-11-10/stamps', { start: '12:30', end: '17:00' }).expect(201);
  await alice.post('/api/days/2026-11-11/stamp', { time: '07:45' }).expect(200);
  await alice.patch('/api/days/2026-11-10', { note: 'Workshop' }).expect(200);
  await alice.patch('/api/days/2026-11-12', { dayType: 'vacation', location: null }).expect(200);
  await alice
    .post('/api/days/2026-11-10/bookings', { workPackageId: pkg.id, quarters: 30, comment: 'X' })
    .expect(201);
  await alice
    .post('/api/days/2026-11-10/bookings', { workPackageId: old.id, quarters: 4 })
    .expect(201);
  await alice.patch(`/api/packages/${old.id}`, { active: false }).expect(200);
  await alice
    .post('/api/me/vacation/entitlements', { validFrom: '2026-01-01', daysPerYear: 30 })
    .expect(201);
  await alice
    .post('/api/me/vacation/entitlements', { validFrom: '2027-01-01', daysPerYear: 27.5 })
    .expect(201);
  await alice
    .put('/api/me/vacation/carryovers/2026', { days: 3.5, expiresOn: '2026-03-31' })
    .expect(200);
}

const exportOf = async (user: string) =>
  (await as(user).get('/api/me/export').expect(200)).body as UserExport;

/** Export ohne Zeitstempel und dateiinterne IDs – zum Vergleich zweier Benutzer. */
function comparable(data: UserExport) {
  const ids = new Map(data.projects.flatMap((p) => p.packages).map((wp, i) => [wp.id, i]));
  return {
    ...data,
    exportedAt: undefined,
    projects: data.projects.map((p) => ({
      ...p,
      packages: p.packages.map((wp) => ({ ...wp, id: ids.get(wp.id) })),
    })),
    bookings: data.bookings.map((b) => ({ ...b, workPackageId: ids.get(b.workPackageId) })),
  };
}

describe('Datensicherung (JSON-Export/-Import)', () => {
  it('exportiert alle Daten des Benutzers', async () => {
    await seedAlice();
    const res = await as('alice').get('/api/me/export').expect(200);
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="zeiterfassung-2026-11-11.json"',
    );
    const data = res.body as UserExport;
    expect(data).toMatchObject({
      format: 'time-tracker-export',
      formatVersion: 4,
      schemaVersion: SCHEMA_VERSION,
      appVersion: '9.9.9',
      settings: {
        region: 'BY',
        trackingStart: '2026-11-02',
        openingBalanceMinutes: 90,
        openingVacationDays: 12.5,
        carryoverExpiry: '03-31',
        autoBreak: false,
        defaultLocation: 'home',
        halfHolidays: false,
      },
    });
    expect(data.schedules).toEqual([
      {
        validFrom: '2026-11-02',
        weeklyMinutes: 2400,
        workdays: ['mon', 'tue', 'wed', 'thu', 'fri'],
      },
      { validFrom: '2027-01-01', weeklyMinutes: 1890, workdays: ['mon', 'tue', 'wed', 'thu'] },
    ]);
    expect(data.days).toEqual([
      { date: '2026-11-10', dayType: null, halfDay: false, location: 'home', note: 'Workshop' },
      { date: '2026-11-11', dayType: null, halfDay: false, location: 'home', note: null },
      { date: '2026-11-12', dayType: 'vacation', halfDay: false, location: null, note: null },
    ]);
    expect(data.stamps).toEqual([
      { date: '2026-11-10', start: '08:00', end: '12:00' },
      { date: '2026-11-10', start: '12:30', end: '17:00' },
      { date: '2026-11-11', start: '07:45', end: null },
    ]);
    expect(data.projects).toHaveLength(2);
    expect(data.projects[0]!.packages.map((p) => [p.name, p.active, p.budgetQuarters])).toEqual([
      ['Konzept', true, 40],
      ['Alt', false, null],
    ]);
    expect(data.bookings.map((b) => b.quarters)).toEqual([30, 4]);
    expect(data.vacationEntitlements).toEqual([
      { validFrom: '2026-01-01', daysPerYear: 30 },
      { validFrom: '2027-01-01', daysPerYear: 27.5 },
    ]);
    expect(data.vacationCarryovers).toEqual([{ year: 2026, days: 3.5, expiresOn: '2026-03-31' }]);

    // Andere Benutzer sind nicht enthalten, nicht eingerichtete erhalten 409.
    const bob = await as('bob').get('/api/me/export').expect(409);
    expect(bob.body.code).toBe('SETUP_REQUIRED');
  });

  it('sichert Stempel über Mitternacht und stellt sie wieder her', async () => {
    await seedAlice();
    await as('alice')
      .post('/api/days/2026-11-09/stamps', { start: '22:00', end: '25:30' })
      .expect(201);
    const data = await exportOf('alice');
    expect(data.stamps).toContainEqual({ date: '2026-11-09', start: '22:00', end: '25:30' });

    await as('bob').post('/api/me/import', data).expect(200);
    expect(comparable(await exportOf('bob'))).toEqual(comparable(data));
  });

  it('stellt eine Sicherung bei einem neuen Benutzer vollständig wieder her', async () => {
    await seedAlice();
    const data = await exportOf('alice');

    const result = (await as('bob').post('/api/me/import', data).expect(200)).body as ImportResult;
    expect(result.user).toMatchObject({ id: 'bob', displayName: 'Name bob', region: 'BY' });
    expect(result.counts).toEqual({
      schedules: 2,
      days: 3,
      stamps: 3,
      projects: 2,
      packages: 2,
      bookings: 2,
      vacationEntitlements: 2,
      vacationCarryovers: 1,
    });
    expect(comparable(await exportOf('bob'))).toEqual(comparable(data));

    const day = (await as('bob').get('/api/days/2026-11-10').expect(200)).body as DayDetail;
    expect(day.bookedQuarters).toBe(34);
    expect(day.bookings.map((b) => b.projectName)).toEqual(['Alpha', 'Alpha']);
    // Alice bleibt unverändert
    expect(comparable(await exportOf('alice'))).toEqual(comparable(data));
  });

  it('ersetzt beim Import alle bisherigen Daten des Benutzers', async () => {
    await seedAlice();
    const data = await exportOf('alice');
    await as('alice').post('/api/days/2026-11-20/stamps', { start: '09:00', end: '10:00' });
    await as('alice').post('/api/projects', { code: 'NEU', name: 'Neu' }).expect(201);

    await as('alice').post('/api/me/import', data).expect(200);
    expect(comparable(await exportOf('alice'))).toEqual(comparable(data));

    const empty = {
      ...data,
      days: [],
      stamps: [],
      projects: [],
      bookings: [],
      settings: { ...data.settings, region: 'NW' },
    };
    const result = (await as('alice').post('/api/me/import', empty).expect(200))
      .body as ImportResult;
    expect(result.user.region).toBe('NW');
    expect((await exportOf('alice')).projects).toEqual([]);
  });

  it('lehnt ungültige Dateien ab, ohne Daten zu verändern', async () => {
    await seedAlice();
    const data = await exportOf('alice');
    const fail = async (body: object, message: RegExp | string) => {
      const res = await as('alice').post('/api/me/import', body).expect(400);
      expect(res.body.error).toMatch(message);
    };

    await fail({}, 'Keine Datensicherung der Zeiterfassung');
    await fail({ ...data, formatVersion: 5 }, /neueren Version/);
    await fail({ ...data, settings: { ...data.settings, region: 'XX' } }, /Einstellungen: /);
    await fail({ ...data, schedules: [] }, /Mindestens ein Arbeitszeitmodell/);
    await fail({ ...data, schedules: 'x' }, 'Arbeitszeitmodelle fehlt in der Datei');
    await fail({ ...data, days: [{ date: '2026-13-01' }] }, /^Tag 1: Datum ungültig/);
    await fail({ ...data, days: [null] }, /^Tag 1: /);
    await fail(
      { ...data, days: [{ ...data.days[0], dayType: 'sick', halfDay: true }] },
      'Tag 1: Halbe Tage gibt es nur für Urlaub, Gleittag und Feiertag',
    );
    await fail(
      { ...data, settings: { ...data.settings, halfHolidays: 'ja' } },
      'Einstellungen: halfHolidays muss true oder false sein',
    );
    await fail(
      { ...data, stamps: [{ date: '2026-11-10', start: '10:00', end: '09:00' }] },
      'Stempel 1: Gehen muss nach Kommen liegen',
    );
    await fail(
      { ...data, stamps: [{ date: '2026-11-10', start: '08:00', end: '32:00' }] },
      'Stempel 1: Gehen muss weniger als 24 Stunden nach Kommen liegen',
    );
    await fail(
      { ...data, stamps: [{ date: '2026-11-10', start: '08:00', end: '48:00' }] },
      /^Stempel 1: Gehen ungültig/,
    );
    await fail({ ...data, projects: [{ name: '', active: true, packages: [] }] }, /^Projekt 1: /);
    const pkg = data.projects[0]!.packages[0]!;
    await fail(
      { ...data, projects: [{ ...data.projects[0]!, packages: [pkg, pkg] }] },
      /Arbeitspaket 2: ID \d+ ist doppelt/,
    );
    await fail(
      { ...data, bookings: [{ ...data.bookings[0]!, workPackageId: 999 }] },
      'Buchung 1: Unbekanntes Arbeitspaket',
    );
    // Verstöße gegen Datenbank-Regeln (z. B. zwei offene Stempel) → kompletter Rollback
    await fail(
      {
        ...data,
        stamps: [
          { date: '2026-11-10', start: '08:00', end: null },
          { date: '2026-11-11', start: '08:00', end: null },
        ],
      },
      /widersprüchliche Daten/,
    );
    await fail({ ...data, days: [data.days[0], data.days[0]] }, /widersprüchliche Daten/);
    await fail(
      { ...data, vacationEntitlements: [{ validFrom: '2026-01-01', daysPerYear: 30.25 }] },
      /^Urlaubsanspruch 1: Jahresurlaub muss zwischen 0 und 366 liegen/,
    );
    await fail(
      { ...data, vacationCarryovers: [{ year: 2026, days: 2, expiresOn: '2027-03-31' }] },
      'Urlaubsübertrag 1: Verfällt am muss im Jahr 2026 liegen',
    );
    await fail({ ...data, vacationEntitlements: undefined }, 'Urlaubsansprüche fehlt in der Datei');

    expect(comparable(await exportOf('alice'))).toEqual(comparable(data));
  });

  it('liest Sicherungen im Format 1 (ohne Urlaubskonto)', async () => {
    await seedAlice();
    const { vacationEntitlements: _e, vacationCarryovers: _c, ...rest } = await exportOf('alice');
    const result = (
      await as('bob')
        .post('/api/me/import', { ...rest, formatVersion: 1 })
        .expect(200)
    ).body as ImportResult;
    expect(result.counts).toMatchObject({ vacationEntitlements: 0, vacationCarryovers: 0 });
    const bob = await exportOf('bob');
    expect(bob.vacationEntitlements).toEqual([]);
    expect(bob.stamps).toHaveLength(3);

    // Format 1 und 2 kannten noch weder Resturlaub zum Start noch Urlaubsverfall.
    const { openingVacationDays: _o, carryoverExpiry: _x, ...settings } = rest.settings;
    await as('bob')
      .post('/api/me/import', { ...(await exportOf('alice')), settings, formatVersion: 2 })
      .expect(200);
    expect((await exportOf('bob')).settings).toMatchObject({
      openingVacationDays: null,
      carryoverExpiry: null,
    });

    // Import ersetzt auch das Urlaubskonto
    await as('alice')
      .post('/api/me/import', { ...rest, formatVersion: 1 })
      .expect(200);
    expect((await exportOf('alice')).vacationCarryovers).toEqual([]);
  });

  it('sichert halbe Tage und die Einstellung „halbe Feiertage“ (Format 4)', async () => {
    await seedAlice();
    await as('alice').patch('/api/me', { halfHolidays: true }).expect(200);
    await as('alice')
      .patch('/api/days/2026-11-13', { dayType: 'vacation', halfDay: true })
      .expect(200);
    const data = await exportOf('alice');
    expect(data.settings.halfHolidays).toBe(true);
    expect(data.days).toContainEqual({
      date: '2026-11-13',
      dayType: 'vacation',
      halfDay: true,
      location: null,
      note: null,
    });

    await as('bob').post('/api/me/import', data).expect(200);
    expect(comparable(await exportOf('bob'))).toEqual(comparable(data));
    const day = (await as('bob').get('/api/days/2026-11-13').expect(200)).body as DayDetail;
    expect(day).toMatchObject({ dayType: 'vacation', halfDay: true, targetMinutes: 240 });

    // Format 3 kannte weder halbe Tage noch die Einstellung: ganze Tage, Einstellung aus.
    const { halfHolidays: _h, ...settings } = data.settings;
    const days = data.days.map(({ halfDay: _d, ...d }) => d);
    await as('bob')
      .post('/api/me/import', { ...data, formatVersion: 3, settings, days })
      .expect(200);
    const old = await exportOf('bob');
    expect(old.settings.halfHolidays).toBe(false);
    expect(old.days.every((d) => !d.halfDay)).toBe(true);
  });

  it('nimmt große Sicherungen über 1 MB an', async () => {
    await seedAlice();
    const data = await exportOf('alice');
    const days = Array.from({ length: 2500 }, (_, i) => ({
      date: addDays('2020-01-01', i),
      dayType: null,
      location: 'office',
      note: 'x'.repeat(500),
    }));
    expect(JSON.stringify({ ...data, days }).length).toBeGreaterThan(1_000_000);
    const result = (
      await as('alice')
        .post('/api/me/import', { ...data, days })
        .expect(200)
    ).body as ImportResult;
    expect(result.counts.days).toBe(2500);

    // Für alle anderen Endpunkte bleibt das Limit von 1 MB.
    await as('alice')
      .patch('/api/days/2026-11-10', { note: 'x'.repeat(1_100_000) })
      .expect(413);
  });
});
