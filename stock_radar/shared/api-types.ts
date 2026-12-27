/** Gemeinsame DTOs von Frontend (src/) und Backend (server/). */

export interface HealthResponse {
  status: 'ok';
  version: string;
}

export interface ApiError {
  error: string;
  /** Maschinenlesbarer Code, z. B. `NOT_FOUND` */
  code?: string;
}

/** Richtung eines Signals: spricht für (`bullish`) oder gegen (`bearish`) einen Einstieg. */
export type SignalDirection = 'bullish' | 'bearish';

/** Erkanntes technisches Signal, z. B. „RSI überverkauft“. */
export interface Signal {
  /** Maschinenlesbare Kennung, z. B. `rsi_oversold` */
  id: string;
  /** Kurzbezeichnung (deutsch) */
  label: string;
  /** Erklärung mit den konkreten Werten */
  detail: string;
  direction: SignalDirection;
  /** Beitrag zum Score (negativ bei `bearish`) */
  weight: number;
}

/** Kennzahlen einer Analyse (Werte in der Währung des Kürzels). */
export interface Indicators {
  rsi14: number | null;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  macd: number | null;
  macdSignal: number | null;
  bollingerLower: number | null;
  bollingerUpper: number | null;
  high52w: number | null;
  low52w: number | null;
  /** Abstand zum 52-Wochen-Hoch in Prozent (≤ 0) */
  fromHighPct: number | null;
  /** Kursveränderung in Prozent über 1 Tag / 1 Monat (21 Börsentage) / 1 Jahr */
  change1dPct: number | null;
  change1mPct: number | null;
  change1yPct: number | null;
  /** Volumen des letzten Tages im Verhältnis zum 20-Tage-Durchschnitt */
  volumeRatio: number | null;
}

/** Ergebnis der Analyse eines Kürzels. */
export interface Analysis {
  symbol: string;
  name: string;
  currency: string;
  /** Letzter Kurs */
  price: number;
  /** ISO-Datum des letzten Kurses */
  date: string;
  /** Chancen-Score 0–100 (50 = neutral) */
  score: number;
  rating: Rating;
  signals: Signal[];
  indicators: Indicators;
}

/** Einstufung des Scores */
export type Rating = 'strong' | 'good' | 'neutral' | 'weak';

/** Eintrag der Watchlist samt letzter Analyse. */
export interface WatchlistEntry {
  symbol: string;
  name: string;
  currency: string;
  exchange: string;
  addedAt: string;
  /** Letzte Analyse; `null`, solange noch keine Kurse abgerufen wurden */
  analysis: Analysis | null;
  /** Fehler beim letzten Abruf, z. B. „Kürzel unbekannt“ */
  error: string | null;
  /** Zeitpunkt der letzten Analyse (ISO) */
  analyzedAt: string | null;
}

export interface AddSymbolsRequest {
  /** Yahoo-Kürzel, z. B. `SAP.DE`, `AAPL` */
  symbols: string[];
}

export interface AddSymbolsResponse {
  added: WatchlistEntry[];
  /** Nicht übernommene Kürzel mit Grund */
  rejected: { symbol: string; reason: string }[];
}

/** Treffer der Kürzelsuche */
export interface SearchResult {
  symbol: string;
  name: string;
  exchange: string;
  type: string;
}

/** Tagesschlusskurs für das Diagramm */
export interface PricePoint {
  date: string;
  close: number;
  volume: number | null;
}

/** Detailansicht eines Kürzels: Analyse und Kursverlauf mit gleitenden Durchschnitten */
export interface SymbolDetail {
  entry: WatchlistEntry;
  history: PricePoint[];
  sma50: (number | null)[];
  sma200: (number | null)[];
}

/** Gemeldete Chance (Verlauf der Benachrichtigungen) */
export interface Alert {
  id: number;
  symbol: string;
  name: string;
  /** Börsentag, auf den sich die Meldung bezieht */
  date: string;
  createdAt: string;
  score: number;
  price: number;
  currency: string;
  signals: string[];
}

/** Zustand der Überwachung */
export interface ScanStatus {
  running: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastError: string | null;
  intervalMinutes: number;
  minScore: number;
  notifications: boolean;
  symbols: number;
}
