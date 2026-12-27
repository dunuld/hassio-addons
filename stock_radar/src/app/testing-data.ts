import type { Analysis, ScanStatus, WatchlistEntry } from '../../shared/api-types';

/** Testdaten für die Komponenten-Tests */
export function analysis(overrides: Partial<Analysis> = {}): Analysis {
  return {
    symbol: 'SAP.DE',
    name: 'SAP SE',
    currency: 'EUR',
    price: 185,
    date: '2026-12-18',
    score: 78,
    rating: 'strong',
    signals: [
      {
        id: 'pullback',
        label: 'Rücksetzer',
        detail: 'An der 50-Tage-Linie',
        direction: 'bullish',
        weight: 12,
      },
      {
        id: 'rsi_overbought',
        label: 'RSI überkauft',
        detail: 'RSI 72',
        direction: 'bearish',
        weight: -10,
      },
    ],
    indicators: {
      rsi14: 45.2,
      sma20: 180,
      sma50: 182,
      sma200: 170,
      macd: 0.5,
      macdSignal: 0.3,
      bollingerLower: 175,
      bollingerUpper: 190,
      high52w: 219.65,
      low52w: 127.5,
      fromHighPct: -15.8,
      change1dPct: 0.9,
      change1mPct: -3.2,
      change1yPct: 12.5,
      volumeRatio: 1.2,
    },
    ...overrides,
  };
}

export function entry(overrides: Partial<WatchlistEntry> = {}): WatchlistEntry {
  return {
    symbol: 'SAP.DE',
    name: 'SAP SE',
    currency: 'EUR',
    exchange: 'XETRA',
    addedAt: '2026-12-01T10:00:00Z',
    analysis: analysis(),
    error: null,
    analyzedAt: '2026-12-18T13:00:00Z',
    ...overrides,
  };
}

export function status(overrides: Partial<ScanStatus> = {}): ScanStatus {
  return {
    running: false,
    lastRunAt: '2026-12-18T13:00:00Z',
    nextRunAt: '2026-12-18T14:00:00Z',
    lastError: null,
    intervalMinutes: 60,
    minScore: 70,
    notifications: true,
    symbols: 1,
    ...overrides,
  };
}
