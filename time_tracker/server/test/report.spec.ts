import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DatedBooking, Project, ProjectReport, WorkPackage } from '../../shared/api-types.js';
import { daysBetween, endOfQuarter, startOfQuarter } from '../../shared/time-calc.js';
import { createApp } from '../src/app.js';
import { openDatabase, type Database } from '../src/db/database.js';
import { budgetForecast } from '../src/services/report.service.js';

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
  const set = <T extends request.Test>(t: T) => t.set('X-Remote-User-Id', user);
  const agent = request(app);
  return {
    get: (url: string) => set(agent.get(url)),
    post: (url: string, body: object = {}) => set(agent.post(url)).send(body),
  };
}

async function setup(user: string) {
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

async function project(user: string, code: string, name: string) {
  return (await as(user).post('/api/projects', { code, name }).expect(201)).body as Project;
}

async function pkg(user: string, projectId: number, name: string, budgetQuarters?: number) {
  return (
    await as(user).post(`/api/projects/${projectId}/packages`, { name, budgetQuarters }).expect(201)
  ).body as WorkPackage;
}

async function book(
  user: string,
  date: string,
  workPackageId: number,
  quarters: number,
  comment?: string,
) {
  await as(user)
    .post(`/api/days/${date}/bookings`, { workPackageId, quarters, comment })
    .expect(201);
}

describe('budgetForecast', () => {
  const base = {
    budgetQuarters: 40,
    bookedQuarters: 20,
    pastQuarters: 16,
    firstBookingDate: '2026-11-02',
    today: '2026-11-11',
  };

  it('rechnet das Tempo seit der ersten Buchung hoch', () => {
    // 16 Viertelstunden in 10 Tagen = 11,2 je Woche; Rest 20 → 12,5 Tage
    expect(budgetForecast(base)).toEqual({
      firstBookingDate: '2026-11-02',
      quartersPerWeek: 11.2,
      exhaustedOn: '2026-11-24',
    });
  });

  it('rechnet mindestens mit einer Woche', () => {
    const f = budgetForecast({ ...base, firstBookingDate: '2026-11-11', pastQuarters: 4 });
    expect(f).toMatchObject({ quartersPerWeek: 4, exhaustedOn: '2026-12-16' });
  });

  it('meldet ein aufgebrauchtes Budget und fehlende Grundlagen', () => {
    expect(budgetForecast({ ...base, bookedQuarters: 40 })?.exhaustedOn).toBeNull();
    expect(budgetForecast({ ...base, bookedQuarters: 50 })?.exhaustedOn).toBeNull();
    expect(budgetForecast({ ...base, budgetQuarters: null })).toBeNull();
    expect(budgetForecast({ ...base, firstBookingDate: null, pastQuarters: 0 })).toBeNull();
  });
});

describe('Datumshilfen der Auswertung', () => {
  it('berechnet Quartale und Tagesabstände', () => {
    expect(startOfQuarter('2026-11-11')).toBe('2026-10-01');
    expect(endOfQuarter('2026-11-11')).toBe('2026-12-31');
    expect(startOfQuarter('2026-02-28')).toBe('2026-01-01');
    expect(endOfQuarter('2026-04-01')).toBe('2026-06-30');
    expect(daysBetween('2026-11-02', '2026-11-11')).toBe(9);
    expect(daysBetween('2026-03-01', '2026-02-28')).toBe(-1);
  });
});

describe('Auswertung je Projekt und Arbeitspaket', () => {
  let alpha: Project;
  let konzept: WorkPackage;
  let support: WorkPackage;
  let beta: Project;
  let betrieb: WorkPackage;

  beforeEach(async () => {
    await setup('alice');
    alpha = await project('alice', 'P1', 'Projekt Alpha');
    konzept = await pkg('alice', alpha.id, 'Konzept', 40);
    support = await pkg('alice', alpha.id, 'Support');
    beta = await project('alice', 'P2', 'Beta');
    betrieb = await pkg('alice', beta.id, 'Betrieb');
    await book('alice', '2026-10-30', konzept.id, 2, 'Vorgespräch');
    await book('alice', '2026-11-02', konzept.id, 8, 'Start');
    await book('alice', '2026-11-05', konzept.id, 8);
    await book('alice', '2026-11-10', support.id, 4, 'Hotline');
    await book('alice', '2026-11-10', betrieb.id, 4);
    await book('alice', '2026-11-12', konzept.id, 4, 'geplant');
  });

  it('summiert je Projekt und Arbeitspaket im Zeitraum', async () => {
    const report = (await as('alice').get('/api/report?from=2026-11-01&to=2026-11-30').expect(200))
      .body as ProjectReport;
    expect(report).toMatchObject({
      from: '2026-11-01',
      to: '2026-11-30',
      asOf: '2026-11-11',
      totalQuarters: 28,
    });
    expect(report.projects.map((p) => [p.name, p.quarters])).toEqual([
      ['Projekt Alpha', 24],
      ['Beta', 4],
    ]);
    const k = report.projects[0]!.packages.find((p) => p.id === konzept.id)!;
    // 18 Viertelstunden bis heute in 13 Tagen (ab 30.10.) → 9,69 je Woche; Rest 18 → 13 Tage
    expect(k).toMatchObject({
      quarters: 20,
      budgetQuarters: 40,
      bookedQuarters: 22,
      remainingQuarters: 18,
      forecast: {
        firstBookingDate: '2026-10-30',
        quartersPerWeek: 9.69,
        exhaustedOn: '2026-11-24',
      },
    });
    const s = report.projects[0]!.packages.find((p) => p.id === support.id)!;
    expect(s).toMatchObject({
      quarters: 4,
      budgetQuarters: null,
      remainingQuarters: null,
      forecast: null,
    });

    const week = (await as('alice').get('/api/report?from=2026-11-09&to=2026-11-15'))
      .body as ProjectReport;
    expect(week.totalQuarters).toBe(12);
    expect(week.projects[0]!.packages.find((p) => p.id === konzept.id)!.quarters).toBe(4);
  });

  it('liefert die einzelnen Buchungen mit Kommentar', async () => {
    const all = (
      await as('alice').get('/api/report/bookings?from=2026-11-01&to=2026-11-30').expect(200)
    ).body as DatedBooking[];
    expect(all).toHaveLength(5);
    expect(all[0]).toMatchObject({ date: '2026-11-02', comment: 'Start', quarters: 8 });

    const byPackage = (
      await as('alice').get(
        `/api/report/bookings?from=2026-10-01&to=2026-11-30&packageId=${konzept.id}`,
      )
    ).body as DatedBooking[];
    expect(byPackage.map((b) => [b.date, b.quarters, b.comment])).toEqual([
      ['2026-10-30', 2, 'Vorgespräch'],
      ['2026-11-02', 8, 'Start'],
      ['2026-11-05', 8, null],
      ['2026-11-12', 4, 'geplant'],
    ]);

    const byProject = (
      await as('alice').get(
        `/api/report/bookings?from=2026-11-10&to=2026-11-10&projectId=${beta.id}`,
      )
    ).body as DatedBooking[];
    expect(byProject).toEqual([
      expect.objectContaining({ projectName: 'Beta', workPackageName: 'Betrieb', quarters: 4 }),
    ]);
  });

  it('validiert den Zeitraum und die Filter', async () => {
    await as('alice').get('/api/report?from=2026-11-30&to=2026-11-01').expect(400);
    await as('alice').get('/api/report?from=x&to=2026-11-01').expect(400);
    await as('alice').get('/api/report?from=2010-01-01&to=2026-12-31').expect(400);
    await as('alice').get('/api/report?from=2017-01-01&to=2026-12-31').expect(200);
    await as('alice')
      .get('/api/report/bookings?from=2026-11-01&to=2026-11-30&packageId=abc')
      .expect(400);
    await as('alice').get('/api/report/bookings?to=2026-11-30').expect(400);
  });

  it('zeigt nur eigene Projekte und Buchungen', async () => {
    await setup('bob');
    const report = (await as('bob').get('/api/report?from=2026-11-01&to=2026-11-30').expect(200))
      .body as ProjectReport;
    expect(report).toMatchObject({ totalQuarters: 0, projects: [] });
    const bookings = (
      await as('bob').get(
        `/api/report/bookings?from=2026-11-01&to=2026-11-30&packageId=${konzept.id}`,
      )
    ).body as DatedBooking[];
    expect(bookings).toEqual([]);
    await request(app).get('/api/report?from=2026-11-01&to=2026-11-30').expect(401);
    await as('carol').get('/api/report?from=2026-11-01&to=2026-11-30').expect(409);
  });
});
