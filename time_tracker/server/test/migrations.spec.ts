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

const TABLES = [
  'app_user',
  'work_schedule',
  'work_day',
  'time_stamp',
  'project',
  'work_package',
  'booking',
];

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

/** Inhalt aller Tabellen (ohne neue Spalten), um Datenverlust zu erkennen. */
function snapshot(db: DatabaseSync, columnsOf = (table: string) => `${table}.*`) {
  return Object.fromEntries(
    TABLES.map((t) => [t, db.prepare(`SELECT ${columnsOf(t)} FROM ${t} ORDER BY rowid`).all()]),
  );
}

const V1_COLUMNS = (table: string) =>
  ({
    project: 'id, user_id, code, name, active',
    work_day: 'user_id, date, day_type, location, note',
  })[table] ?? `${table}.*`;

/** Test-Migration v2 wie eine echte künftige Schemaänderung: neue Spalte + Tabellen-Neuaufbau. */
const V2: Migration = {
  version: 2,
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
      ALTER TABLE work_day ADD COLUMN half_day INTEGER NOT NULL DEFAULT 0;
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

  it('migriert über mehrere Versionen auf einmal (v0 → v2)', () => {
    const db = openDb(dbFile(), [...MIGRATIONS, V2]);
    expect(schemaVersion(db)).toBe(2);
    expect(db.prepare('SELECT color FROM project').all()).toEqual([]);
  });

  it('öffnet eine aktuelle Datenbank ohne Migration und ohne Sicherung', () => {
    const file = dbFile();
    seedV1(openDb(file));
    open.pop()!.close();
    const log = vi.fn();
    const db = openDb(file, undefined, log);
    expect(schemaVersion(db)).toBe(SCHEMA_VERSION);
    expect(existsSync(backupPath(file, 1))).toBe(false);
    expect(log).not.toHaveBeenCalled();
  });

  it('migriert v1 mit Beispieldaten ohne Verlust und legt vorher eine Sicherung an', () => {
    const file = dbFile();
    const v1 = openDb(file);
    seedV1(v1);
    const before = snapshot(v1);
    v1.close();

    const log = vi.fn();
    const db = openDb(file, [...MIGRATIONS, V2], log);
    expect(schemaVersion(db)).toBe(2);
    // Alle Daten sind noch da – auch Arbeitspakete und Buchungen am neu aufgebauten `project`.
    expect(snapshot(db, V1_COLUMNS)).toEqual(before);
    expect(db.prepare('SELECT DISTINCT color FROM project').all()).toEqual([{ color: '#888888' }]);
    expect(db.prepare('SELECT half_day FROM work_day').all()).toHaveLength(3);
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
    expect(log).toHaveBeenCalledWith(expect.stringContaining('v2 (Test: Projektfarbe)'));

    // Kaskaden funktionieren nach dem Neuaufbau weiterhin
    db.prepare("DELETE FROM app_user WHERE id = 'bob'").run();
    expect(db.prepare("SELECT * FROM booking WHERE user_id = 'bob'").all()).toEqual([]);
  });

  it('rollt eine fehlgeschlagene Migration vollständig zurück', () => {
    const file = dbFile();
    const v1 = openDb(file);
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
    expect(() => openDb(file, [...MIGRATIONS, broken])).toThrow(
      /Migration auf Schema v2 \(Kaputt\) fehlgeschlagen: Absichtlicher Fehler/,
    );

    const db = openDb(file);
    expect(schemaVersion(db)).toBe(1);
    expect(snapshot(db)).toEqual(before);
    expect(existsSync(backupPath(file, 1))).toBe(true);
  });

  it('lehnt Migrationen ab, die Fremdschlüssel verletzen', () => {
    const file = dbFile();
    seedV1(openDb(file));
    open.pop()!.close();
    const orphan: Migration = {
      version: 2,
      description: 'Verwaist',
      up: (db) => db.exec('DELETE FROM work_package WHERE id = 10'),
    };
    expect(() => openDb(file, [...MIGRATIONS, orphan])).toThrow(/Fremdschlüssel verletzt/);
    expect(schemaVersion(openDb(file))).toBe(1);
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
    expect(() => migrate(db, ':memory:', [{ ...V2 }])).toThrow(/lückenlos/);
    db.close();
  });

  it('ersetzt eine ältere Sicherung gleicher Version', () => {
    const file = dbFile();
    seedV1(openDb(file));
    open.pop()!.close();
    const old = new DatabaseSync(backupPath(file, 1));
    old.exec('CREATE TABLE alt (x)');
    old.close();
    openDb(file, [...MIGRATIONS, V2]);
    const backup = new DatabaseSync(backupPath(file, 1), { readOnly: true });
    expect(backup.prepare("SELECT name FROM sqlite_master WHERE name = 'alt'").get()).toBe(
      undefined,
    );
    backup.close();
  });
});
