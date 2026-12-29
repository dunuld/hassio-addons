import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ensureDefaultCategories, ensureSavingsCategory, seedDefaults } from './seed.js';

/** Kapselt den SQLite-Treiber (node:sqlite); bei Bedarf gegen better-sqlite3 austauschbar. */
export type Database = DatabaseSync;

/** Ältere Versionen (1, 2) stammen aus Vorabversionen mit inzwischen entfernten Migrationen. */
export const SCHEMA_VERSION = 3;

/**
 * Rein additive Schema-Ergänzungen ohne Versionswechsel: laufen bei jedem Start idempotent und
 * ergänzen so auch bestehende v3-Datenbanken ohne Datenverlust (keine Migration im engeren Sinn).
 *
 * `pending_assignments`: manuelle Zuordnungen aus einer Datensicherung, deren Buchung (noch)
 * nicht importiert ist; werden beim Import des passenden Auszugs angewendet und dann gelöscht.
 * `key` = stabiler Schlüssel aus IBAN, Buchungsdatum, Betrag, Empfänger, Hash des
 * Verwendungszwecks und laufender Nummer (siehe `assignment-key.ts`).
 *
 * `settings`: App-Einstellungen als Schlüssel/Wert (JSON-kodiert, siehe `settings.ts`); fehlende
 * Schlüssel gelten als Standardwert.
 */
export const ADDITIVE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS pending_assignments (
  key          TEXT    PRIMARY KEY,
  iban         TEXT    NOT NULL,
  booking_date TEXT    NOT NULL,
  amount_cents INTEGER NOT NULL,
  counterparty TEXT    NOT NULL,
  purpose_hash TEXT    NOT NULL,
  occurrence   INTEGER NOT NULL CHECK (occurrence >= 0),
  category_id  INTEGER NOT NULL REFERENCES categories (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS pending_assignments_by_iban ON pending_assignments (iban);
CREATE INDEX IF NOT EXISTS pending_assignments_by_category ON pending_assignments (category_id);
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

/**
 * Spalten, die seit Schema v3 an bestehende Tabellen angehängt wurden (rein additiv, mit
 * Standardwert, daher ohne Datenverlust). Neue Datenbanken erhalten sie direkt aus `schema.sql`;
 * die Definitionen müssen dort identisch sein.
 *
 * `rules.direction`, `rules.min_cents`, `rules.max_cents` (1.6.0): Bedingungen einer Regel –
 * Richtung (`any`/`in`/`out`) und Bereich des Betrags ohne Vorzeichen in Cent.
 *
 * `categories.budget_cents` (1.9.0): optionales Monatsbudget einer Ausgabenkategorie in Cent
 * (`NULL` = kein Budget). Nach einem Umbau durch {@link ensureCategoryKinds} ist die Spalte schon
 * aus `schema.sql` vorhanden.
 */
export const ADDITIVE_COLUMNS: readonly { table: string; column: string; definition: string }[] = [
  {
    table: 'rules',
    column: 'direction',
    definition: "TEXT NOT NULL DEFAULT 'any' CHECK (direction IN ('any', 'in', 'out'))",
  },
  {
    table: 'rules',
    column: 'min_cents',
    definition: 'INTEGER CHECK (min_cents IS NULL OR min_cents >= 0)',
  },
  {
    table: 'rules',
    column: 'max_cents',
    definition: 'INTEGER CHECK (max_cents IS NULL OR max_cents >= 0)',
  },
  {
    table: 'categories',
    column: 'budget_cents',
    definition: 'INTEGER CHECK (budget_cents IS NULL OR budget_cents > 0)',
  },
];

/** Hängt fehlende Spalten aus {@link ADDITIVE_COLUMNS} an (idempotent). */
function ensureAdditiveColumns(db: Database): void {
  for (const { table, column, definition } of ADDITIVE_COLUMNS) {
    const exists = db
      .prepare(`PRAGMA table_info(${table})`)
      .all()
      .some((row) => row['name'] === column);
    if (!exists) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

const schemaSql = (): string => readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

/**
 * Kategorie-Typ `savings` (1.8.0): Die CHECK-Bedingung von `categories.kind` lässt sich in SQLite
 * nicht nachträglich ändern. Bestehende v3-Datenbanken erhalten daher einmalig eine neu
 * aufgebaute Tabelle `categories` mit der Definition aus `schema.sql` – gleiche IDs und Inhalte,
 * daher ohne Datenverlust. Regeln, Buchungen und Vormerkungen verweisen weiter über die ID darauf;
 * Index und Trigger der Fallback-Kategorien legt `ensureDefaultCategories()` danach wieder an.
 * Läuft außerhalb einer Transaktion, weil sich `foreign_keys` nur dort umschalten lässt (sonst
 * würde `DROP TABLE` Regeln löschen und Zuordnungen leeren). Gibt `true` zurück, wenn umgebaut wurde.
 */
export function ensureCategoryKinds(db: Database): boolean {
  const current = db
    .prepare("SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = 'categories'")
    .get()?.['sql'];
  if (typeof current !== 'string' || current.includes("'savings'")) return false;

  const ddl = /CREATE TABLE categories \([\s\S]*?\n\);/.exec(schemaSql())?.[0];
  if (!ddl) throw new Error('schema.sql: Definition der Tabelle categories nicht gefunden');
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    transaction(db, () => {
      db.exec(ddl.replace('CREATE TABLE categories', 'CREATE TABLE categories_new'));
      db.exec(
        `INSERT INTO categories_new (id, name, color, kind, sort, is_default)
         SELECT id, name, color, kind, sort, is_default FROM categories`,
      );
      db.exec('DROP TABLE categories');
      db.exec('ALTER TABLE categories_new RENAME TO categories');
    });
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
  return true;
}

/**
 * Öffnet (oder erstellt) die Datenbank, wendet das Schema an und legt bei der
 * Erstinitialisierung die Standardkategorien und -regeln an.
 * `file` = Dateipfad oder `:memory:` (Tests).
 */
export function openDatabase(file: string): Database {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });

  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA foreign_keys = ON');
    db.exec('PRAGMA busy_timeout = 5000');
    if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
    initSchema(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/**
 * Legt eine neue Datenbank mit dem aktuellen Schema an. Es gibt keine Migrationen:
 * Datenbanken mit anderer Schema-Version werden abgelehnt. Ergänzungen aus
 * {@link ADDITIVE_SCHEMA_SQL}, {@link ADDITIVE_COLUMNS} und {@link ensureCategoryKinds} sowie die
 * Kategorie „Sparen & Anlegen“ werden bei jedem Start (idempotent) ergänzt.
 */
function initSchema(db: Database): void {
  const version = Number(db.prepare('PRAGMA user_version').get()?.['user_version'] ?? 0);
  if (version !== 0 && version !== SCHEMA_VERSION) {
    throw new Error(
      `Die Datenbank hat Schema v${version}, dieses Add-on erwartet v${SCHEMA_VERSION}. ` +
        'Bitte budget.db löschen – sie wird beim nächsten Start neu angelegt.',
    );
  }
  if (version === SCHEMA_VERSION) ensureCategoryKinds(db);
  transaction(db, () => {
    if (version === 0) {
      db.exec(schemaSql());
      seedDefaults(db);
    }
    db.exec(ADDITIVE_SCHEMA_SQL);
    ensureAdditiveColumns(db);
    ensureDefaultCategories(db);
    ensureSavingsCategory(db);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });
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
