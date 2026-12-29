import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  backupPath,
  migrate,
  openDatabase,
  SCHEMA_VERSION,
  schemaVersion,
  type Database,
} from '../src/db/database.js';
import { MIGRATIONS, type Migration } from '../src/db/migrations.js';

/** Tabellen in Schema v1 */
const V1_TABLES = [
  'app_user',
  'work_schedule',
  'work_day',
  'time_stamp',
  'project',
  'work_package',
  'booking',
];
const TABLES = [...V1_TABLES, 'vacation_entitlement', 'vacation_carryover'];

/** Migrationsliste bis Schema v1 – zum Anlegen einer „alten“ Datenbank */
const V1 = MIGRATIONS.slice(0, 1);

const tempDirs: string[] = [];
const open: Database[] = [];

function dbFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'time-tracker-migration-'));
  tempDirs.push(dir);
  return join(dir, 'time_tracker.db');
}

/** Öffnet die Datenbank und merkt sie zum Schließen vor; Meldungen landen in `log`. */
function openDb(file: string, migrations?: readonly Migration[], log = vi.fn()) {
  const db = openDatabase(file, { migrations, log });
  open.push(db);
  return db;
}

afterEach(() => {
  open.splice(0).forEach((db) => db.isOpen && db.close());
  tempDirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

/** Beispieldaten in Schema v1 – alles, was nur im Add-on erfasst wird. */
function seedV1(db: Database): void {
  db.exec(`
    INSERT INTO app_user (id, display_name, region, tracking_start, opening_balance_min, auto_break, default_location)
      VALUES ('alice', 'Alice', 'BY', '2026-11-02', 90, 1, 'home'),
             ('bob', 'Bob', 'NW', '2026-01-01', -30, 0, 'office');
    INSERT INTO work_schedule (user_id, valid_from, weekly_minutes, workdays)
      VALUES ('alice', '2026-11-02', 2400, 'mon,tue,wed,thu,fri'),
             ('alice', '2027-01-01', 1890, 'mon,tue,wed,thu'),
             ('bob', '2026-01-01', 2400, 'mon,tue,wed,thu,fri');
    INSERT INTO work_day (user_id, date, day_type, location, note)
      VALUES ('alice', '2026-11-10', NULL, 'home', 'Workshop'),
             ('alice', '2026-11-11', 'vacation', NULL, NULL),
             ('bob', '2026-11-10', 'sick', 'office', NULL);
    INSERT INTO time_stamp (user_id, date, start_time, end_time)
      VALUES ('alice', '2026-11-10', '08:00', '12:00'),
             ('alice', '2026-11-10', '12:30', '17:15'),
             ('alice', '2026-11-12', '07:45', NULL);
    INSERT INTO project (id, user_id, code, name, active)
      VALUES (1, 'alice', 'P1', 'Projekt Alpha', 1), (2, 'bob', NULL, 'Intern', 0);
    INSERT INTO work_package (id, project_id, code, name, active, budget_quarters)
      VALUES (10, 1, 'AP-12', 'Konzept', 1, 40), (11, 1, NULL, 'Alt', 0, NULL),
             (20, 2, 'X', 'Orga', 1, NULL);
    INSERT INTO booking (user_id, date, work_package_id, quarters, comment)
      VALUES ('alice', '2026-11-10', 10, 30, 'Abstimmung'),
             ('alice', '2026-11-10', 11, 4, NULL),
             ('bob', '2026-11-09', 20, 32, NULL);
  `);
}

/** Inhalt aller v1-Tabellen (ohne neue Spalten), um Datenverlust zu erkennen. */
function snapshot(db: DatabaseSync, columnsOf = (table: string) => `${table}.*`) {
  return Object.fromEntries(
    V1_TABLES.map((t) => [t, db.prepare(`SELECT ${columnsOf(t)} FROM ${t} ORDER BY rowid`).all()]),
  );
}

const V1_COLUMNS = (table: string) =>
  ({
    project: 'id, user_id, code, name, active',
    work_day: 'user_id, date, day_type, location, note',
    app_user:
      'id, display_name, region, tracking_start, opening_balance_min, auto_break, default_location, created_at',
  })[table] ?? `${table}.*`;

/** Test-Migration nach der aktuellen Version wie eine echte künftige Schemaänderung: neue Spalte + Tabellen-Neuaufbau. */
const NEXT: Migration = {
  version: SCHEMA_VERSION + 1,
  description: 'Test: Projektfarbe',
  up: (db) =>
    db.exec(`
      CREATE TABLE project_new (
        id      INTEGER PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
        code    TEXT,
        name    TEXT NOT NULL,
        active  INTEGER NOT NULL DEFAULT 1,
        color   TEXT NOT NULL DEFAULT '#888888',
        UNIQUE (user_id, code)
      );
      INSERT INTO project_new (id, user_id, code, name, active)
        SELECT id, user_id, code, name, active FROM project;
      DROP TABLE project;
      ALTER TABLE project_new RENAME TO project;
      ALTER TABLE work_day ADD COLUMN reminder INTEGER NOT NULL DEFAULT 0;
    `),
};

describe('Datenbank-Migrationen', () => {
  it('legt eine leere Datenbank direkt in der aktuellen Version an – ohne Sicherung', () => {
    const file = dbFile();
    const log = vi.fn();
    const db = openDb(file, undefined, log);
    expect(schemaVersion(db)).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBe(MIGRATIONS.length);
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((r) => r['name']);
    expect(tables).toEqual([...TABLES].sort());
    expect(existsSync(backupPath(file, 0))).toBe(false);
    expect(log).not.toHaveBeenCalled();
  });

  it('migriert über mehrere Versionen auf einmal (v0 → aktuell + Test-Migration)', () => {
    const db = openDb(dbFile(), [...MIGRATIONS, NEXT]);
    expect(schemaVersion(db)).toBe(NEXT.version);
    expect(db.prepare('SELECT color FROM project').all()).toEqual([]);
  });

  it('öffnet eine aktuelle Datenbank ohne Migration und ohne Sicherung', () => {
    const file = dbFile();
    seedV1(openDb(file));
    open.pop()!.close();
    const log = vi.fn();
    const db = openDb(file, undefined, log);
    expect(schemaVersion(db)).toBe(SCHEMA_VERSION);
    expect(existsSync(backupPath(file, SCHEMA_VERSION))).toBe(false);
    expect(log).not.toHaveBeenCalled();
  });

  it('migriert v1 mit Beispieldaten ohne Verlust und legt vorher eine Sicherung an', () => {
    const file = dbFile();
    const v1 = openDb(file, V1);
    seedV1(v1);
    const before = snapshot(v1);
    v1.close();

    const log = vi.fn();
    const db = openDb(file, [...MIGRATIONS, NEXT], log);
    expect(schemaVersion(db)).toBe(NEXT.version);
    // Alle Daten sind noch da – auch Arbeitspakete und Buchungen am neu aufgebauten `project`.
    expect(snapshot(db, V1_COLUMNS)).toEqual(before);
    expect(db.prepare('SELECT DISTINCT color FROM project').all()).toEqual([{ color: '#888888' }]);
    expect(db.prepare('SELECT reminder FROM work_day').all()).toHaveLength(3);
    expect(db.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    // Sicherungskopie im Zustand vor der Migration
    const backupFile = backupPath(file, 1);
    expect(backupFile).toBe(`${file}.bak-v1`);
    const backup = new DatabaseSync(backupFile, { readOnly: true });
    expect(schemaVersion(backup)).toBe(1);
    expect(snapshot(backup)).toEqual(before);
    backup.close();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('.bak-v1'));
    expect(log).toHaveBeenCalledWith(expect.stringContaining('v2 (Urlaubskonto)'));
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining(`v${NEXT.version} (Test: Projektfarbe)`),
    );

    // Kaskaden funktionieren nach dem Neuaufbau weiterhin
    db.prepare("DELETE FROM app_user WHERE id = 'bob'").run();
    expect(db.prepare("SELECT * FROM booking WHERE user_id = 'bob'").all()).toEqual([]);
  });

  it('v2 (Urlaubskonto): migriert v1 mit Beispieldaten ohne Verlust', () => {
    const file = dbFile();
    const v1 = openDb(file, V1);
    seedV1(v1);
    const before = snapshot(v1);
    v1.close();

    const log = vi.fn();
    const db = openDb(file, MIGRATIONS.slice(0, 2), log);
    expect(schemaVersion(db)).toBe(2);
    expect(snapshot(db)).toEqual(before);
    expect(existsSync(backupPath(file, 1))).toBe(true);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('v2 (Urlaubskonto)'));

    // Neue Tabellen sind leer, nutzbar und hängen am Benutzer.
    expect(db.prepare('SELECT * FROM vacation_entitlement').all()).toEqual([]);
    expect(db.prepare('SELECT * FROM vacation_carryover').all()).toEqual([]);
    db.exec(`
      INSERT INTO vacation_entitlement (user_id, valid_from, days_per_year)
        VALUES ('alice', '2026-01-01', 30), ('bob', '2026-01-01', 27.5);
      INSERT INTO vacation_carryover (user_id, year, days, expires_on)
        VALUES ('alice', 2026, 4.5, '2026-03-31'), ('bob', 2026, 2, NULL);
    `);
    expect(
      db.prepare("SELECT days_per_year FROM vacation_entitlement WHERE user_id = 'bob'").get(),
    ).toEqual({ days_per_year: 27.5 });
    expect(() =>
      db.exec(
        "INSERT INTO vacation_entitlement (user_id, valid_from, days_per_year) VALUES ('alice', '2027-01-01', -1)",
      ),
    ).toThrow(/CHECK constraint failed/);
    expect(() =>
      db.exec("INSERT INTO vacation_carryover (user_id, year, days) VALUES ('nobody', 2026, 1)"),
    ).toThrow(/FOREIGN KEY constraint failed/);
    db.prepare("DELETE FROM app_user WHERE id = 'bob'").run();
    expect(db.prepare('SELECT user_id FROM vacation_entitlement').all()).toEqual([
      { user_id: 'alice' },
    ]);
    expect(db.prepare('SELECT user_id FROM vacation_carryover').all()).toEqual([
      { user_id: 'alice' },
    ]);
  });

  it('v3 (Resturlaub zum Start): migriert v2 mit Beispieldaten ohne Verlust', () => {
    const file = dbFile();
    const v2 = openDb(file, MIGRATIONS.slice(0, 2));
    seedV1(v2);
    v2.exec(`
      INSERT INTO vacation_entitlement (user_id, valid_from, days_per_year)
        VALUES ('alice', '2026-01-01', 30);
      INSERT INTO vacation_carryover (user_id, year, days, expires_on)
        VALUES ('alice', 2026, 4.5, '2026-03-31');
    `);
    const vacation = (db: DatabaseSync) => [
      db.prepare('SELECT * FROM vacation_entitlement').all(),
      db.prepare('SELECT * FROM vacation_carryover').all(),
    ];
    const before = snapshot(v2);
    const vacationBefore = vacation(v2);
    v2.close();

    const db = openDb(file, MIGRATIONS.slice(0, 3));
    expect(schemaVersion(db)).toBe(3);
    expect(snapshot(db, V1_COLUMNS)).toEqual(before);
    expect(vacation(db)).toEqual(vacationBefore);
    expect(existsSync(backupPath(file, 2))).toBe(true);
    expect(db.prepare('SELECT DISTINCT opening_vacation_days AS d FROM app_user').all()).toEqual([
      { d: null },
    ]);
    db.exec("UPDATE app_user SET opening_vacation_days = 7.5 WHERE id = 'alice'");
    expect(() => db.exec('UPDATE app_user SET opening_vacation_days = -1')).toThrow(
      /CHECK constraint failed/,
    );
  });

  it('v4 (Urlaubsverfall): migriert v3 mit Beispieldaten ohne Verlust', () => {
    const file = dbFile();
    const v3 = openDb(file, MIGRATIONS.slice(0, 3));
    seedV1(v3);
    v3.exec("UPDATE app_user SET opening_vacation_days = 7.5 WHERE id = 'alice'");
    const before = snapshot(v3, V1_COLUMNS);
    v3.close();

    const db = openDb(file, MIGRATIONS.slice(0, 4));
    expect(schemaVersion(db)).toBe(4);
    expect(snapshot(db, V1_COLUMNS)).toEqual(before);
    expect(
      db.prepare('SELECT opening_vacation_days AS d, carryover_expiry AS e FROM app_user').all(),
    ).toEqual([
      { d: 7.5, e: null },
      { d: null, e: null },
    ]);
  });

  it('v5 (Halbe Tage): migriert v4 mit Beispieldaten ohne Verlust', () => {
    const file = dbFile();
    const v4 = openDb(file, MIGRATIONS.slice(0, 4));
    seedV1(v4);
    v4.exec(`
      UPDATE app_user SET opening_vacation_days = 7.5, carryover_expiry = '03-31' WHERE id = 'alice';
      INSERT INTO vacation_entitlement (user_id, valid_from, days_per_year)
        VALUES ('alice', '2026-01-01', 30);
      INSERT INTO vacation_carryover (user_id, year, days, expires_on)
        VALUES ('alice', 2026, 4.5, '2026-03-31');
    `);
    const extra = (db: DatabaseSync) => [
      db.prepare('SELECT opening_vacation_days, carryover_expiry FROM app_user').all(),
      db.prepare('SELECT * FROM vacation_entitlement').all(),
      db.prepare('SELECT * FROM vacation_carryover').all(),
    ];
    const before = snapshot(v4, V1_COLUMNS);
    const extraBefore = extra(v4);
    v4.close();

    const log = vi.fn();
    const db = openDb(file, MIGRATIONS.slice(0, 5), log);
    expect(schemaVersion(db)).toBe(5);
    expect(snapshot(db, V1_COLUMNS)).toEqual(before);
    expect(extra(db)).toEqual(extraBefore);
    expect(existsSync(backupPath(file, 4))).toBe(true);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('v5 (Halbe Tage)'));

    // Bestehende Tage sind ganze Tage, die Einstellung „halbe Feiertage“ ist aus.
    expect(
      db.prepare('SELECT date, day_type, half_day FROM work_day ORDER BY rowid').all(),
    ).toEqual([
      { date: '2026-11-10', day_type: null, half_day: 0 },
      { date: '2026-11-11', day_type: 'vacation', half_day: 0 },
      { date: '2026-11-10', day_type: 'sick', half_day: 0 },
    ]);
    expect(db.prepare('SELECT DISTINCT half_holidays AS h FROM app_user').all()).toEqual([
      { h: 0 },
    ]);
    db.exec("UPDATE work_day SET half_day = 1 WHERE user_id = 'alice' AND date = '2026-11-11'");
    db.exec("UPDATE app_user SET half_holidays = 1 WHERE id = 'alice'");
    expect(() => db.exec('UPDATE work_day SET half_day = 2')).toThrow(/CHECK constraint failed/);
    expect(() => db.exec('UPDATE app_user SET half_holidays = NULL')).toThrow(
      /NOT NULL constraint failed/,
    );
  });

  it('rollt eine fehlgeschlagene Migration vollständig zurück', () => {
    const file = dbFile();
    const v1 = openDb(file, V1);
    seedV1(v1);
    const before = snapshot(v1);
    v1.close();

    const broken: Migration = {
      version: 2,
      description: 'Kaputt',
      up: (db) => {
        db.exec('ALTER TABLE work_day ADD COLUMN half_day INTEGER');
        db.exec('DELETE FROM booking');
        throw new Error('Absichtlicher Fehler');
      },
    };
    expect(() => openDb(file, [...V1, broken])).toThrow(
      /Migration auf Schema v2 \(Kaputt\) fehlgeschlagen: Absichtlicher Fehler/,
    );

    const db = openDb(file, V1);
    expect(schemaVersion(db)).toBe(1);
    expect(snapshot(db)).toEqual(before);
    expect(existsSync(backupPath(file, 1))).toBe(true);
  });

  it('lehnt Migrationen ab, die Fremdschlüssel verletzen', () => {
    const file = dbFile();
    seedV1(openDb(file, V1));
    open.pop()!.close();
    const orphan: Migration = {
      version: 2,
      description: 'Verwaist',
      up: (db) => db.exec('DELETE FROM work_package WHERE id = 10'),
    };
    expect(() => openDb(file, [...V1, orphan])).toThrow(/Fremdschlüssel verletzt/);
    expect(schemaVersion(openDb(file, V1))).toBe(1);
  });

  it('meldet eine neuere Datenbank-Version als bekannt mit klarem Fehler', () => {
    const file = dbFile();
    const db = openDb(file);
    db.exec('PRAGMA user_version = 7');
    db.close();
    expect(() => openDatabase(file, { log: vi.fn() })).toThrow(
      `Die Datenbank hat Schema v7, dieses Add-on kennt nur bis v${SCHEMA_VERSION}.`,
    );
    expect(existsSync(backupPath(file, 7))).toBe(false);
  });

  it('verlangt eine lückenlose Migrationsliste', () => {
    const db = new DatabaseSync(':memory:');
    expect(() => migrate(db, ':memory:', [{ ...NEXT }])).toThrow(/lückenlos/);
    db.close();
  });

  it('ersetzt eine ältere Sicherung gleicher Version', () => {
    const file = dbFile();
    seedV1(openDb(file, V1));
    open.pop()!.close();
    const old = new DatabaseSync(backupPath(file, 1));
    old.exec('CREATE TABLE alt (x)');
    old.close();
    openDb(file, [...MIGRATIONS, NEXT]);
    const backup = new DatabaseSync(backupPath(file, 1), { readOnly: true });
    expect(backup.prepare("SELECT name FROM sqlite_master WHERE name = 'alt'").get()).toBe(
      undefined,
    );
    backup.close();
  });
});
