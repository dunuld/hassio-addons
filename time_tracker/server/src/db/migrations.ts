import { readFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';

/**
 * Ein Schritt von Schema v`version - 1` auf v`version`. `up` läuft in einer Transaktion
 * (mit ausgeschalteten Fremdschlüsseln, damit Tabellen neu aufgebaut werden können);
 * `PRAGMA user_version` setzt der Aufrufer.
 */
export interface Migration {
  version: number;
  description: string;
  up: (db: DatabaseSync) => void;
}

/** Migration aus einer SQL-Datei in `./migrations/` (wird beim Build mitkopiert). */
export function sqlFile(name: string): (db: DatabaseSync) => void {
  return (db) => db.exec(readFileSync(new URL(`./migrations/${name}`, import.meta.url), 'utf8'));
}

/**
 * Alle Migrationen in aufsteigender, lückenloser Reihenfolge. Bestehende Einträge nie ändern –
 * neue Schemaänderungen immer als neue Version anhängen (`002_….sql` oder Funktion).
 */
export const MIGRATIONS: readonly Migration[] = [
  { version: 1, description: 'Grundschema', up: sqlFile('001_grundschema.sql') },
  { version: 2, description: 'Urlaubskonto', up: sqlFile('002_urlaubskonto.sql') },
  {
    version: 3,
    description: 'Resturlaub zum Start',
    up: sqlFile('003_resturlaub_zum_start.sql'),
  },
  { version: 4, description: 'Urlaubsverfall', up: sqlFile('004_urlaubsverfall.sql') },
  { version: 5, description: 'Halbe Tage', up: sqlFile('005_halbe_tage.sql') },
];
