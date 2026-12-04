import { mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS, type Migration } from './migrations.js';

/** Kapselt den SQLite-Treiber (node:sqlite). */
export type Database = DatabaseSync;

/** Schema-Version, die dieses Add-on anlegt bzw. auf die es migriert. */
export const SCHEMA_VERSION = MIGRATIONS.at(-1)!.version;

export interface OpenOptions {
  /** Migrationsliste (Tests); Standard: {@link MIGRATIONS} */
  migrations?: readonly Migration[];
  /** Ausgabe für Migrationsmeldungen; Standard: `console.log` */
  log?: (message: string) => void;
}

/**
 * Öffnet (oder erstellt) die Datenbank und bringt das Schema auf den aktuellen Stand.
 * `file` = Dateipfad oder `:memory:` (Tests).
 */
export function openDatabase(file: string, options: OpenOptions = {}): Database {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });

  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA foreign_keys = ON');
    db.exec('PRAGMA busy_timeout = 5000');
    if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
    migrate(db, file, options.migrations ?? MIGRATIONS, options.log ?? console.log);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/** Pfad der Sicherungskopie vor der Migration von Schema v`version`. */
export const backupPath = (file: string, version: number): string => `${file}.bak-v${version}`;

export function schemaVersion(db: Database): number {
  return Number(db.prepare('PRAGMA user_version').get()?.['user_version'] ?? 0);
}

function assertConsecutive(migrations: readonly Migration[]): void {
  migrations.forEach((m, i) => {
    if (m.version !== i + 1)
      throw new Error(
        `Migrationen müssen lückenlos bei v1 beginnen (v${m.version} an Stelle ${i + 1})`,
      );
  });
}

/**
 * Vorwärtsgerichtete Migrationen über `PRAGMA user_version`: Jede ausstehende Migration läuft
 * in einer eigenen Transaktion. Bevor eine bestehende Datenbank migriert wird, entsteht neben
 * ihr die Sicherungskopie `<datei>.bak-v<alt>` (eine vorhandene gleichen Namens wird ersetzt).
 * Eine neue, leere Datenbank (v0) wird ohne Sicherung angelegt.
 */
export function migrate(
  db: Database,
  file: string,
  migrations: readonly Migration[],
  log: (message: string) => void = () => undefined,
): void {
  assertConsecutive(migrations);
  const target = migrations.length;
  const current = schemaVersion(db);
  if (current > target) {
    throw new Error(
      `Die Datenbank hat Schema v${current}, dieses Add-on kennt nur bis v${target}. ` +
        'Bitte eine aktuelle Version des Add-ons installieren – ein Downgrade wird nicht unterstützt.',
    );
  }

  const pending = migrations.slice(current);
  if (current > 0 && pending.length && file !== ':memory:') {
    const backup = backupPath(file, current);
    rmSync(backup, { force: true });
    // VACUUM INTO erstellt eine konsistente Kopie, auch im WAL-Modus.
    db.prepare('VACUUM INTO ?').run(backup);
    log(`Sicherungskopie vor der Migration angelegt: ${backup}`);
  }

  for (const migration of pending) {
    // Fremdschlüssel lassen sich nur außerhalb einer Transaktion umschalten (Tabellen-Neuaufbau).
    db.exec('PRAGMA foreign_keys = OFF');
    try {
      transaction(db, () => {
        migration.up(db);
        const violations = db.prepare('PRAGMA foreign_key_check').all();
        if (violations.length)
          throw new Error(`Migration v${migration.version}: Fremdschlüssel verletzt`);
        db.exec(`PRAGMA user_version = ${migration.version}`);
      });
    } catch (error) {
      throw new Error(
        `Migration auf Schema v${migration.version} (${migration.description}) fehlgeschlagen: ` +
          (error instanceof Error ? error.message : String(error)),
        { cause: error },
      );
    } finally {
      db.exec('PRAGMA foreign_keys = ON');
    }
    if (current > 0)
      log(`Datenbank migriert auf Schema v${migration.version} (${migration.description})`);
  }
}

/** Führt `fn` in einer Transaktion aus; bei Fehlern wird zurückgerollt. Nicht verschachteln. */
export function transaction<T>(db: Database, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}
