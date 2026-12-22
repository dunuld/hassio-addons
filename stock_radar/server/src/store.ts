import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Alert, Analysis, WatchlistEntry } from '../../shared/api-types.js';
import type { Bar } from './analysis/analyzer.js';

export const SCHEMA_VERSION = 1;

/**
 * Schema v1. Spätere Änderungen werden als neue Migration angehängt, nie in diesem Text –
 * die Watchlist und der Meldungsverlauf lassen sich nicht neu importieren.
 */
const SCHEMA_V1 = `
  CREATE TABLE watchlist (
    symbol    TEXT PRIMARY KEY,
    name      TEXT NOT NULL,
    currency  TEXT NOT NULL DEFAULT '',
    exchange  TEXT NOT NULL DEFAULT '',
    added_at  TEXT NOT NULL
  );
  -- Letzte Analyse und Kurshistorie je Kürzel (wird bei jedem Lauf ersetzt)
  CREATE TABLE analyses (
    symbol       TEXT PRIMARY KEY REFERENCES watchlist (symbol) ON DELETE CASCADE,
    analysis     TEXT,
    bars         TEXT,
    error        TEXT,
    analyzed_at  TEXT NOT NULL
  );
  -- Gemeldete Chancen; je Kürzel und Börsentag höchstens eine Meldung
  CREATE TABLE alerts (
    id          INTEGER PRIMARY KEY,
    symbol      TEXT NOT NULL,
    name        TEXT NOT NULL,
    date        TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    score       INTEGER NOT NULL,
    price       REAL NOT NULL,
    currency    TEXT NOT NULL,
    signals     TEXT NOT NULL,
    UNIQUE (symbol, date)
  );
  CREATE INDEX alerts_symbol ON alerts (symbol, date);
`;

const MIGRATIONS: string[] = [SCHEMA_V1];

type Row = Record<string, unknown>;

export function openDatabase(file: string): DatabaseSync {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const version = Number((db.prepare('PRAGMA user_version').get() as Row)['user_version']);
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return db;
}

const parse = <T>(value: unknown): T | null =>
  typeof value === 'string' && value ? (JSON.parse(value) as T) : null;

export interface NewEntry {
  symbol: string;
  name: string;
  currency: string;
  exchange: string;
}

/** Zugriff auf Watchlist, Analysen und Meldungen. */
export class RadarStore {
  constructor(
    private readonly db: DatabaseSync,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private toEntry(row: Row): WatchlistEntry {
    return {
      symbol: String(row['symbol']),
      name: String(row['name']),
      currency: String(row['currency']),
      exchange: String(row['exchange']),
      addedAt: String(row['added_at']),
      analysis: parse<Analysis>(row['analysis']),
      error: (row['error'] as string | null) ?? null,
      analyzedAt: (row['analyzed_at'] as string | null) ?? null,
    };
  }

  private static readonly SELECT = `
    SELECT w.*, a.analysis, a.error, a.analyzed_at
    FROM watchlist w LEFT JOIN analyses a ON a.symbol = w.symbol`;

  /** Watchlist, sortiert nach Score (absteigend), Kürzel ohne Analyse zuletzt. */
  list(): WatchlistEntry[] {
    return (this.db.prepare(RadarStore.SELECT).all() as Row[])
      .map((row) => this.toEntry(row))
      .sort(
        (a, b) =>
          (b.analysis?.score ?? -1) - (a.analysis?.score ?? -1) || a.symbol.localeCompare(b.symbol),
      );
  }

  get(symbol: string): WatchlistEntry | null {
    const row = this.db.prepare(`${RadarStore.SELECT} WHERE w.symbol = ?`).get(symbol) as
      Row | undefined;
    return row ? this.toEntry(row) : null;
  }

  symbols(): string[] {
    return (this.db.prepare('SELECT symbol FROM watchlist ORDER BY symbol').all() as Row[]).map(
      (row) => String(row['symbol']),
    );
  }

  has(symbol: string): boolean {
    return this.db.prepare('SELECT 1 FROM watchlist WHERE symbol = ?').get(symbol) !== undefined;
  }

  add(entry: NewEntry): void {
    this.db
      .prepare(
        'INSERT INTO watchlist (symbol, name, currency, exchange, added_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(entry.symbol, entry.name, entry.currency, entry.exchange, this.now().toISOString());
  }

  remove(symbol: string): boolean {
    return (
      Number(this.db.prepare('DELETE FROM watchlist WHERE symbol = ?').run(symbol).changes) > 0
    );
  }

  /** Speichert das Ergebnis eines Abrufs (Analyse und Kurse oder Fehler). */
  saveAnalysis(
    symbol: string,
    analysis: Analysis | null,
    bars: Bar[] | null,
    error: string | null,
  ) {
    this.db
      .prepare(
        `INSERT INTO analyses (symbol, analysis, bars, error, analyzed_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (symbol) DO UPDATE SET
           analysis = COALESCE(excluded.analysis, analysis),
           bars = COALESCE(excluded.bars, bars),
           error = excluded.error,
           analyzed_at = excluded.analyzed_at`,
      )
      .run(
        symbol,
        analysis ? JSON.stringify(analysis) : null,
        bars ? JSON.stringify(bars) : null,
        error,
        this.now().toISOString(),
      );
    if (analysis) {
      this.db
        .prepare('UPDATE watchlist SET name = ?, currency = ? WHERE symbol = ?')
        .run(analysis.name, analysis.currency, symbol);
    }
  }

  bars(symbol: string): Bar[] {
    const row = this.db.prepare('SELECT bars FROM analyses WHERE symbol = ?').get(symbol) as
      Row | undefined;
    return parse<Bar[]>(row?.['bars']) ?? [];
  }

  /**
   * Legt eine Meldung an, sofern für das Kürzel an diesem Börsentag noch keine existiert und die
   * letzte Meldung mindestens `cooldownDays` Tage zurückliegt. Gibt die neue Meldung zurück.
   */
  addAlert(analysis: Analysis, cooldownDays: number): Alert | null {
    const latest = this.db
      .prepare('SELECT MAX(date) AS date FROM alerts WHERE symbol = ?')
      .get(analysis.symbol) as Row;
    const lastDate = latest['date'] as string | null;
    if (lastDate) {
      const days = (Date.parse(analysis.date) - Date.parse(lastDate)) / 86_400_000;
      if (days < cooldownDays) return null;
    }
    const signals = analysis.signals.filter((s) => s.direction === 'bullish').map((s) => s.label);
    const createdAt = this.now().toISOString();
    const result = this.db
      .prepare(
        `INSERT INTO alerts (symbol, name, date, created_at, score, price, currency, signals)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        analysis.symbol,
        analysis.name,
        analysis.date,
        createdAt,
        analysis.score,
        analysis.price,
        analysis.currency,
        JSON.stringify(signals),
      );
    return {
      id: Number(result.lastInsertRowid),
      symbol: analysis.symbol,
      name: analysis.name,
      date: analysis.date,
      createdAt,
      score: analysis.score,
      price: analysis.price,
      currency: analysis.currency,
      signals,
    };
  }

  alerts(limit = 200): Alert[] {
    return (
      this.db
        .prepare('SELECT * FROM alerts ORDER BY created_at DESC, id DESC LIMIT ?')
        .all(limit) as Row[]
    ).map((row) => ({
      id: Number(row['id']),
      symbol: String(row['symbol']),
      name: String(row['name']),
      date: String(row['date']),
      createdAt: String(row['created_at']),
      score: Number(row['score']),
      price: Number(row['price']),
      currency: String(row['currency']),
      signals: parse<string[]>(row['signals']) ?? [],
    }));
  }

  clearAlerts(): void {
    this.db.exec('DELETE FROM alerts');
  }
}
