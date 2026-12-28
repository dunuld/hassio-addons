import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Database } from '../src/db/database.js';
import { HolidayCalendar } from '../src/holidays.js';
import { StampService } from '../src/services/stamp.service.js';
import { TimeService } from '../src/services/time.service.js';
import { StampEventHandler, parseStampEvent } from '../src/stamp-events.js';

let db: Database;
let now: Date;
let ms: number;
let logs: string[];
let handler: StampEventHandler;

const set = (day: number, hour: number, minute = 0) => {
  now = new Date(2026, 10, day, hour, minute);
  ms = now.getTime();
};
const send = (aktion: string, extra: object = {}) =>
  handler.handle({ benutzer: 'person.anna', aktion, ...extra });
const stamps = () =>
  db
    .prepare('SELECT user_id, date, start_time, end_time FROM time_stamp ORDER BY id')
    .all()
    .map((r) => Object.values(r).join(' '));
const location = (date: string) =>
  db.prepare('SELECT location FROM work_day WHERE date = ?').get(date)?.['location'];

beforeEach(() => {
  db = openDatabase(':memory:');
  const insert = db.prepare(
    `INSERT INTO app_user (id, display_name, region, tracking_start) VALUES (?, ?, 'BY', '2026-11-02')`,
  );
  insert.run('u1', 'Anna');
  insert.run('u2', 'Ben');
  logs = [];
  set(11, 8);
  const time = new TimeService(db, new HolidayCalendar(), () => now);
  const users: Record<string, string> = {
    'person.anna': 'u1',
    'person.ben': 'u2',
    'person.neu': 'u3',
  };
  handler = new StampEventHandler(time, new StampService(db, time), {
    userIdOf: async (person) => users[person] ?? null,
    log: (m) => logs.push(m),
    clock: () => ms,
  });
});
afterEach(() => db.close());

describe('parseStampEvent', () => {
  it('liest Person, Aktion und Ort', () => {
    const base = { benutzer: 'person.anna', aktion: 'kommen' };
    expect(parseStampEvent({ ...base, ort: 'home_office' })).toEqual({
      person: 'person.anna',
      action: 'in',
      location: 'home',
    });
    expect(parseStampEvent({ ...base, ort: '' }).location).toBeNull();
  });

  it.each([
    [undefined, 'benutzer'],
    [{ benutzer: 'person.a/../../config', aktion: 'kommen' }, 'benutzer'],
    [{ benutzer: 'person.anna' }, 'aktion'],
    [{ benutzer: 'person.anna', aktion: 'toString' }, 'aktion'],
    [{ benutzer: 'person.anna', aktion: 'kommen', ort: 'mond' }, 'ort'],
  ])('lehnt %j ab', (data, field) => {
    expect(() => parseStampEvent(data)).toThrow(field);
  });
});

describe('Stempeln per Event', () => {
  it('schaltet um und trennt Benutzer', async () => {
    await send('umschalten', { ort: 'home_office' });
    expect(location('2026-11-11')).toBe('home');
    await handler.handle({ benutzer: 'person.ben', aktion: 'umschalten' });
    set(11, 16, 30);
    await send('umschalten', { ort: 'office' });
    expect(stamps()).toEqual(['u1 2026-11-11 08:00 16:30', 'u2 2026-11-11 08:00 ']);
    expect(location('2026-11-11')).toBe('home'); // Ort gilt nur beim Kommen
    expect(logs.at(-1)).toBe('Stempel per Event: person.anna – Gehen 16:30');
  });

  it('ist bei kommen und gehen wiederholbar', async () => {
    await send('gehen');
    expect(stamps()).toEqual([]);
    await send('kommen');
    set(11, 9);
    await send('kommen');
    set(11, 12);
    await send('gehen');
    set(11, 13);
    await send('gehen');
    expect(stamps()).toEqual(['u1 2026-11-11 08:00 12:00']);
    expect(logs.at(-1)).toContain('bereits ausgestempelt');
  });

  it('ignoriert Tasterprellen, auch gleichzeitig eintreffende Events', async () => {
    await send('kommen');
    set(11, 17);
    await Promise.all([send('umschalten'), send('umschalten')]);
    expect(stamps()).toEqual(['u1 2026-11-11 08:00 17:00']);
    expect(logs.at(-1)).toContain('ignoriert');
    ms += 10_000;
    await send('umschalten');
    expect(stamps()).toHaveLength(2);
  });

  it('beendet die Nachtschicht, aber keinen vergessenen Stempel', async () => {
    set(10, 22);
    await send('kommen');
    set(11, 6);
    await send('kommen');
    expect(logs.at(-1)).toContain('bitte zuerst ausstempeln');
    await send('gehen');
    expect(stamps()).toEqual(['u1 2026-11-10 22:00 30:00']);

    set(11, 9);
    await send('umschalten');
    set(12, 8);
    await send('umschalten');
    expect(logs.at(-1)).toContain('länger als 16 Stunden');
    expect(stamps().at(-1)).toBe('u1 2026-11-11 09:00 ');
  });

  it('protokolliert unbekannte Personen und arbeitet danach weiter', async () => {
    await handler.handle({ benutzer: 'person.gast', aktion: 'kommen' });
    expect(logs.at(-1)).toContain('keinem Home-Assistant-Benutzer');
    await handler.handle({ benutzer: 'person.neu', aktion: 'kommen' });
    expect(logs.at(-1)).toContain('Einrichtung');
    await handler.handle(null);
    expect(logs.at(-1)).toContain('abgelehnt');
    await send('kommen');
    expect(stamps()).toHaveLength(1);
  });
});
