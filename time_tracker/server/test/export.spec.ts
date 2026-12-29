import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { HomeOfficeYear, MonthReport, Project, WorkPackage } from '../../shared/api-types.js';
import { createApp } from '../src/app.js';
import { decimal, hours, toCsv } from '../src/csv.js';
import { openDatabase, type Database } from '../src/db/database.js';

// „Heute“ ist Mittwoch, 11.11.2026, 10:00 Uhr
const NOW = new Date(2026, 10, 11, 10, 0);
const BOM = '﻿';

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

async function setup(user: string) {
  await as(user)
    .post('/api/me', {
      region: 'BY',
      trackingStart: '2026-11-02',
      openingBalanceMinutes: 60,
      autoBreak: true,
      defaultLocation: 'office',
      weeklyMinutes: 2400,
      workdays: ['mon', 'tue', 'wed', 'thu', 'fri'],
    })
    .expect(201);
}

async function stamp(user: string, date: string, start: string, end: string | null) {
  await as(user).post(`/api/days/${date}/stamps`, { start, end }).expect(201);
}

/** Beispielmonat: Home Office, Arbeit über Mitternacht, Urlaub und ein laufender Tag */
async function seed(user = 'alice') {
  await setup(user);
  await stamp(user, '2026-11-02', '08:00', '12:00');
  await stamp(user, '2026-11-02', '12:30', '17:00');
  await as(user).patch('/api/days/2026-11-02', { location: 'home', note: 'Notiz; "wichtig"' });
  await stamp(user, '2026-11-03', '14:00', '24:30');
  await as(user).patch('/api/days/2026-11-04', { dayType: 'vacation' }).expect(200);
  await stamp(user, '2026-11-11', '08:00', null);
}

const lines = (csv: string) => csv.replace(BOM, '').trimEnd().split('\r\n');

describe('CSV-Hilfen', () => {
  it('formatiert Zahlen mit Dezimalkomma', () => {
    expect(decimal(7.5)).toBe('7,50');
    expect(hours(450)).toBe('7,50');
    expect(hours(-30)).toBe('-0,50');
    expect(hours(-0.1)).toBe('0,00');
  });

  it('setzt BOM, Semikolon, CRLF, Anführungszeichen und Formelschutz', () => {
    const csv = toCsv(
      ['A', 'B'],
      [
        ['=1+1', 'a;"b"'],
        ['-1,00', null],
      ],
      [0, 1],
    );
    expect(csv.startsWith(BOM)).toBe(true);
    expect(csv).toBe(`${BOM}A;B\r\n'=1+1;"a;""b"""\r\n'-1,00;\r\n`);
    // Zahlenspalten ohne Formelschutz
    expect(toCsv(['Zahl'], [['-1,00']])).toBe(`${BOM}Zahl\r\n-1,00\r\n`);
  });
});

describe('GET /api/export/month', () => {
  it('liefert je Tag Kommen/Gehen, Pause, Netto, Soll, Differenz, Ort und Tagesart', async () => {
    await seed();
    const r = (await as('alice').get('/api/export/month?month=2026-11').expect(200))
      .body as MonthReport;
    expect(r).toMatchObject({
      month: '2026-11',
      from: '2026-11-01',
      to: '2026-11-30',
      displayName: 'Name alice',
      asOf: '2026-11-11',
    });
    expect(r.days).toHaveLength(30);
    const byDate = new Map(r.days.map((d) => [d.date, d]));
    expect(byDate.get('2026-11-01')).toMatchObject({ untracked: true, firstStart: null });
    expect(byDate.get('2026-11-02')).toMatchObject({
      firstStart: '08:00',
      lastEnd: '17:00',
      breakMinutes: 30,
      targetMinutes: 480,
      diffMinutes: 30,
      location: 'home',
      dayType: 'work',
    });
    expect(byDate.get('2026-11-02')!.calc.netMinutes).toBe(510);
    // Über Mitternacht, 45 Minuten Pause automatisch abgezogen
    expect(byDate.get('2026-11-03')).toMatchObject({
      firstStart: '14:00',
      lastEnd: '24:30',
      breakMinutes: 45,
      diffMinutes: 105,
    });
    expect(byDate.get('2026-11-04')).toMatchObject({ dayType: 'vacation', targetMinutes: 0 });
    // Laufender Tag: noch kein Gehen
    expect(byDate.get('2026-11-11')).toMatchObject({ firstStart: '08:00', lastEnd: null });

    expect(r.totals).toMatchObject({ homeDays: 1, officeDays: 2, breakMinutes: 75 });
    expect(r.totals.diffMinutes).toBe(30 + 105 - 4 * 480 - 360);
    expect(r.balanceBeforeMinutes).toBe(60);
    expect(r.balanceAfterMinutes).toBe(60 + r.totals.diffMinutes);
  });

  it('prüft den Monat und den Benutzer', async () => {
    await setup('alice');
    await as('alice').get('/api/export/month?month=2026-13').expect(400);
    await as('alice').get('/api/export/month').expect(400);
    await as('bob').get('/api/export/month?month=2026-11').expect(409);
  });
});

describe('GET /api/export/days.csv', () => {
  it('exportiert die erfassten Tage Excel-kompatibel', async () => {
    await seed();
    const res = await as('alice')
      .get('/api/export/days.csv?from=2026-10-30&to=2026-11-04')
      .expect(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="zeiterfassung-tage-2026-10-30-2026-11-04.csv"',
    );
    expect(res.text.startsWith(BOM)).toBe(true);
    expect(lines(res.text)).toEqual([
      'Datum;Wochentag;Tagesart;Ort;Kommen;Gehen;Pause (h);Netto (h);Soll (h);Differenz (h);Notiz',
      // Tage vor dem Startdatum fehlen
      '02.11.2026;Mo;Arbeitstag;Home Office;08:00;17:00;0,50;8,50;8,00;0,50;"Notiz; ""wichtig"""',
      '03.11.2026;Di;Arbeitstag;Office;14:00;00:30 (+1);0,75;9,75;8,00;1,75;',
      '04.11.2026;Mi;Urlaub;;;;0,00;0,00;0,00;0,00;',
    ]);
  });

  it('kennzeichnet halbe Tage und halbe Feiertage (#81)', async () => {
    await setup('alice');
    await as('alice').patch('/api/me', { halfHolidays: true }).expect(200);
    await stamp('alice', '2026-12-23', '08:00', '12:00');
    await as('alice')
      .patch('/api/days/2026-12-23', { dayType: 'vacation', halfDay: true, location: 'home' })
      .expect(200);
    const res = await as('alice')
      .get('/api/export/days.csv?from=2026-12-23&to=2026-12-24')
      .expect(200);
    expect(lines(res.text).slice(1)).toEqual([
      '23.12.2026;Mi;½ Urlaub;Home Office;08:00;12:00;0,00;4,00;4,00;0,00;',
      '24.12.2026;Do;½ Feiertag (Heiligabend);;;;0,00;0,00;4,00;0,00;',
    ]);
    // Die gearbeitete Hälfte zählt als Home-Office-Tag
    const r = (await as('alice').get('/api/export/home-office?year=2026').expect(200))
      .body as HomeOfficeYear;
    expect(r.days).toEqual([{ date: '2026-12-23', netMinutes: 240 }]);
  });

  it('prüft den Zeitraum', async () => {
    await setup('alice');
    await as('alice').get('/api/export/days.csv?from=2026-11-02&to=2026-11-01').expect(400);
    await as('alice').get('/api/export/days.csv?from=2025-01-01&to=2026-12-31').expect(400);
    await as('alice').get('/api/export/days.csv?from=2026-01-01').expect(400);
  });
});

describe('GET /api/export/bookings.csv', () => {
  it('exportiert Buchungen mit Projekt-/Paketcode und Dezimalstunden', async () => {
    await setup('alice');
    const project = (
      await as('alice').post('/api/projects', { code: 'P-1', name: 'Alpha' }).expect(201)
    ).body as Project;
    const pkg = (
      await as('alice')
        .post(`/api/projects/${project.id}/packages`, { code: 'AP1', name: 'Konzept' })
        .expect(201)
    ).body as WorkPackage;
    const other = (
      await as('alice').post(`/api/projects/${project.id}/packages`, { name: 'Ohne' }).expect(201)
    ).body as WorkPackage;
    await as('alice')
      .post('/api/days/2026-11-02/bookings', {
        workPackageId: pkg.id,
        quarters: 6,
        comment: '=Formel',
      })
      .expect(201);
    await as('alice')
      .post('/api/days/2026-11-03/bookings', { workPackageId: other.id, quarters: 1 })
      .expect(201);
    // anderer Benutzer bleibt außen vor
    await setup('bob');

    const res = await as('alice')
      .get('/api/export/bookings.csv?from=2026-11-01&to=2026-11-30')
      .expect(200);
    expect(res.headers['content-disposition']).toContain(
      'zeiterfassung-buchungen-2026-11-01-2026-11-30.csv',
    );
    expect(lines(res.text)).toEqual([
      'Datum;Projektcode;Projekt;Paketcode;Arbeitspaket;Stunden;Kommentar',
      "02.11.2026;P-1;Alpha;AP1;Konzept;1,50;'=Formel",
      '03.11.2026;P-1;Alpha;;Ohne;0,25;',
    ]);
    const empty = await as('bob')
      .get('/api/export/bookings.csv?from=2026-11-01&to=2026-11-30')
      .expect(200);
    expect(lines(empty.text)).toHaveLength(1);
  });
});

describe('GET /api/export/home-office', () => {
  it('listet die Home-Office-Tage eines Jahres', async () => {
    await seed();
    await stamp('alice', '2026-11-05', '08:00', '12:00');
    await as('alice').patch('/api/days/2026-11-05', { location: 'home' });
    // Urlaub im Home Office zählt nicht
    await as('alice').patch('/api/days/2026-11-04', { location: 'home' });

    const r = (await as('alice').get('/api/export/home-office?year=2026').expect(200))
      .body as HomeOfficeYear;
    expect(r).toEqual({
      year: 2026,
      homeDays: 2,
      officeDays: 2,
      days: [
        { date: '2026-11-02', netMinutes: 510 },
        { date: '2026-11-05', netMinutes: 240 },
      ],
    });

    const res = await as('alice').get('/api/export/home-office.csv?year=2026').expect(200);
    expect(res.headers['content-disposition']).toContain('zeiterfassung-home-office-2026.csv');
    expect(lines(res.text)).toEqual([
      'Datum;Wochentag;Netto (h)',
      '02.11.2026;Mo;8,50',
      '05.11.2026;Do;4,00',
    ]);
    await as('alice').get('/api/export/home-office?year=abc').expect(400);
  });
});
