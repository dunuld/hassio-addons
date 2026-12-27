import { describe, expect, it } from 'vitest';
import { analyze, MIN_BARS, ratingFor, type Bar } from '../src/analysis/analyzer.js';
import {
  bollinger,
  crossedAbove,
  crossedBelow,
  ema,
  last,
  macd,
  rsi,
  sma,
} from '../src/analysis/indicators.js';

/** Börsentage ab 2025-01-01 mit den angegebenen Schlusskursen */
export function bars(closes: number[], volumes?: (number | null)[]): Bar[] {
  const start = Date.parse('2025-01-01T00:00:00Z');
  return closes.map((close, i) => ({
    date: new Date(start + i * 86_400_000).toISOString().slice(0, 10),
    close,
    volume: volumes ? (volumes[i] ?? null) : 1000,
  }));
}

const linear = (n: number, from: number, step: number): number[] =>
  Array.from({ length: n }, (_, i) => from + i * step);

const ids = (closes: number[], volumes?: (number | null)[]): string[] =>
  analyze({ symbol: 'T', name: 'Test', currency: 'EUR', bars: bars(closes, volumes) })!.signals.map(
    (s) => s.id,
  );

describe('Indikatoren', () => {
  it('berechnet SMA und EMA', () => {
    expect(sma([1, 2, 3, 4], 2)).toEqual([null, 1.5, 2.5, 3.5]);
    expect(ema([1, 2, 3], 5)).toEqual([null, null, null]);
    const e = ema([2, 4, 6, 8], 2);
    expect(e[1]).toBe(3);
    expect(e[2]).toBeCloseTo(5);
    expect(e[3]).toBeCloseTo(7);
  });

  it('berechnet den RSI nach Wilder', () => {
    expect(rsi([1, 2, 3], 14).every((v) => v === null)).toBe(true);
    expect(last(rsi(linear(20, 1, 1)))).toBe(100);
    expect(last(rsi(linear(20, 100, -1)))).toBe(0);
    expect(last(rsi(new Array<number>(20).fill(5)))).toBe(50);
    const mixed = rsi([10, 11, 10, 11, 10, 11, 10, 11, 10, 11, 10, 11, 10, 11, 10, 11], 14);
    expect(last(mixed)).toBeGreaterThan(40);
    expect(last(mixed)).toBeLessThan(60);
  });

  it('berechnet MACD, Signallinie und Bollinger-Bänder', () => {
    const { macd: line, signal } = macd(linear(40, 10, 1));
    expect(line[24]).toBeNull();
    expect(line[25]).not.toBeNull();
    expect(signal[32]).toBeNull();
    expect(signal[33]).not.toBeNull();
    expect(macd([1, 2]).signal.every((v) => v === null)).toBe(true);

    const bands = bollinger(new Array<number>(25).fill(10));
    expect(last(bands.middle)).toBe(10);
    expect(last(bands.upper)).toBe(10);
    expect(last(bands.lower)).toBe(10);
  });

  it('erkennt Kreuzungen', () => {
    expect(crossedAbove([1, 2, 3], [2, 2, 2], 2)).toBe(true);
    expect(crossedAbove([1, 2, 3], 2.5, 1)).toBe(true);
    expect(crossedAbove([3, 3, 3], 2, 3)).toBe(false);
    expect(crossedAbove([null, 3], [2, 2], 2)).toBe(false);
    expect(crossedBelow([3, 2, 1], [2, 2, 2], 2)).toBe(true);
    expect(crossedBelow([3, 2, 1], 1.5, 1)).toBe(true);
    expect(last([], 0)).toBeNull();
  });
});

describe('Analyse', () => {
  it('braucht genug Kursdaten', () => {
    const input = { symbol: 'T', name: 'T', currency: 'EUR' };
    expect(analyze({ ...input, bars: bars(linear(MIN_BARS - 1, 10, 1)) })).toBeNull();
    // Ungültige Kurse zählen nicht mit
    const withGaps = bars([...linear(MIN_BARS - 1, 10, 1), 0]);
    expect(analyze({ ...input, bars: withGaps })).toBeNull();
  });

  it('stuft Scores ein', () => {
    expect(ratingFor(80)).toBe('strong');
    expect(ratingFor(65)).toBe('good');
    expect(ratingFor(50)).toBe('neutral');
    expect(ratingFor(10)).toBe('weak');
  });

  it('liefert Kennzahlen zum letzten Kurs', () => {
    const closes = linear(300, 100, 0.5);
    const a = analyze({ symbol: 'T', name: 'Test', currency: 'EUR', bars: bars(closes) })!;
    expect(a.price).toBe(closes[299]);
    expect(a.date).toBe(bars(closes)[299]!.date);
    expect(a.indicators.high52w).toBe(closes[299]);
    expect(a.indicators.fromHighPct).toBe(0);
    expect(a.indicators.sma200).not.toBeNull();
    expect(a.indicators.change1yPct).toBeGreaterThan(0);
    expect(a.indicators.volumeRatio).toBe(1);
  });

  it('erkennt Aufwärtstrend und überkauften RSI', () => {
    const signals = ids(linear(260, 100, 1));
    expect(signals).toContain('uptrend');
    expect(signals).toContain('rsi_overbought');
  });

  it('erkennt Abwärtstrend, überverkauften RSI, unteres Bollinger-Band und Einbruch', () => {
    const closes = [...linear(230, 300, -0.5), ...linear(30, 185, -2.5), 90];
    const a = analyze({ symbol: 'T', name: 'T', currency: 'EUR', bars: bars(closes) })!;
    const signals = a.signals.map((s) => s.id);
    expect(signals).toEqual(
      expect.arrayContaining(['downtrend', 'rsi_oversold', 'bollinger_lower', 'falling_knife']),
    );
    // Bullische Signale stehen vor bärischen
    const weights = a.signals.map((s) => s.weight);
    expect(weights).toEqual([...weights].sort((x, y) => y - x));
  });

  it('erkennt einen Rücksetzer im Aufwärtstrend', () => {
    // Langer Anstieg, dann Rücklauf an die 50-Tage-Linie
    const closes = [...linear(250, 50, 0.4), ...linear(8, 149, -1.2)];
    expect(ids(closes)).toEqual(expect.arrayContaining(['uptrend', 'pullback']));
  });

  it('erkennt Golden Cross und Death Cross', () => {
    const golden = [...linear(200, 200, -0.5), ...linear(70, 100, 3)];
    const crossDay = (closes: number[], id: string): boolean =>
      Array.from({ length: closes.length - 220 }, (_, k) => closes.slice(0, 220 + k)).some((c) =>
        ids(c).includes(id),
      );
    expect(crossDay(golden, 'golden_cross')).toBe(true);
    const death = [...linear(200, 100, 0.5), ...linear(70, 200, -3)];
    expect(crossDay(death, 'death_cross')).toBe(true);
  });

  it('erkennt RSI-Erholung und MACD-Kreuzungen', () => {
    const closes = [...linear(60, 100, 0), ...linear(20, 100, -2), ...linear(4, 62, 3)];
    expect(ids(closes)).toEqual(expect.arrayContaining(['rsi_recovery', 'macd_cross']));
    const down = [...linear(60, 100, 0), ...linear(20, 100, 2), ...linear(4, 138, -3)];
    expect(ids(down)).toContain('macd_cross_down');
  });

  it('erkennt Ausbruch auf Jahreshoch und Kaufvolumen', () => {
    const closes = [...linear(200, 100, 0.1), 125];
    const volumes = [...new Array<number>(200).fill(1000), 3000];
    expect(ids(closes, volumes)).toContain('breakout');

    const spike = [...linear(200, 100, 0.1), 115, 116];
    const spikeVol = [...new Array<number>(201).fill(1000), 2500];
    expect(ids(spike, spikeVol)).toContain('volume_spike');
    // Ohne Volumendaten kein Volumensignal
    expect(ids(spike, new Array<null>(202).fill(null))).not.toContain('volume_spike');
  });

  it('begrenzt den Score auf 0 bis 100', () => {
    const crash = [...linear(230, 300, -0.5), ...linear(30, 185, -2.5)];
    const a = analyze({ symbol: 'T', name: 'T', currency: 'EUR', bars: bars(crash) })!;
    expect(a.score).toBeGreaterThanOrEqual(0);
    expect(a.score).toBeLessThanOrEqual(100);
  });
});
