/**
 * Technische Indikatoren auf Tagesschlusskursen. Alle Funktionen liefern eine Reihe gleicher Länge
 * wie die Eingabe; Werte, für die noch nicht genug Historie vorliegt, sind `null`.
 */

export type Series = (number | null)[];

/** Einfacher gleitender Durchschnitt über `period` Werte. */
export function sma(values: number[], period: number): Series {
  const out: Series = new Array<number | null>(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i]!;
    if (i >= period) sum -= values[i - period]!;
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

/** Exponentieller gleitender Durchschnitt; startet mit dem SMA der ersten `period` Werte. */
export function ema(values: number[], period: number): Series {
  const out: Series = new Array<number | null>(values.length).fill(null);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i]! * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Relative Stärke nach Wilder (Standard: 14 Tage), 0–100. */
export function rsi(values: number[], period = 14): Series {
  const out: Series = new Array<number | null>(values.length).fill(null);
  if (values.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = values[i]! - values[i - 1]!;
    if (diff > 0) gain += diff;
    else loss -= diff;
  }
  gain /= period;
  loss /= period;
  const value = (): number =>
    loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss);
  out[period] = value();
  for (let i = period + 1; i < values.length; i++) {
    const diff = values[i]! - values[i - 1]!;
    gain = (gain * (period - 1) + Math.max(diff, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-diff, 0)) / period;
    out[i] = value();
  }
  return out;
}

export interface MacdResult {
  macd: Series;
  signal: Series;
}

/** MACD (12/26) mit Signallinie (9-Tage-EMA des MACD). */
export function macd(values: number[], fast = 12, slow = 26, signalPeriod = 9): MacdResult {
  const fastEma = ema(values, fast);
  const slowEma = ema(values, slow);
  const line: Series = values.map((_, i) => {
    const f = fastEma[i] ?? null;
    const s = slowEma[i] ?? null;
    return f === null || s === null ? null : f - s;
  });
  const start = line.findIndex((v) => v !== null);
  const signal: Series = new Array<number | null>(values.length).fill(null);
  if (start >= 0) {
    const defined = line.slice(start) as number[];
    ema(defined, signalPeriod).forEach((v, i) => (signal[start + i] = v));
  }
  return { macd: line, signal };
}

export interface BollingerResult {
  middle: Series;
  upper: Series;
  lower: Series;
}

/** Bollinger-Bänder (20 Tage, 2 Standardabweichungen). */
export function bollinger(values: number[], period = 20, width = 2): BollingerResult {
  const middle = sma(values, period);
  const upper: Series = new Array<number | null>(values.length).fill(null);
  const lower: Series = new Array<number | null>(values.length).fill(null);
  for (let i = period - 1; i < values.length; i++) {
    const mean = middle[i]!;
    let variance = 0;
    for (let j = i - period + 1; j <= i; j++) variance += (values[j]! - mean) ** 2;
    const sd = Math.sqrt(variance / period);
    upper[i] = mean + width * sd;
    lower[i] = mean - width * sd;
  }
  return { middle, upper, lower };
}

/** Letzter Wert einer Reihe bzw. der Wert `offset` Schritte davor. */
export const last = (series: Series, offset = 0): number | null =>
  series[series.length - 1 - offset] ?? null;

/**
 * Hat `a` die Reihe `b` innerhalb der letzten `days` Schritte von unten nach oben gekreuzt?
 * (`b` darf auch eine Konstante sein.)
 */
export function crossedAbove(a: Series, b: Series | number, days: number): boolean {
  const at = (s: Series | number, i: number): number | null =>
    typeof s === 'number' ? s : (s[i] ?? null);
  const end = a.length - 1;
  for (let i = end; i > end - days && i > 0; i--) {
    const a0 = a[i - 1] ?? null;
    const a1 = a[i] ?? null;
    const b0 = at(b, i - 1);
    const b1 = at(b, i);
    if (a0 === null || a1 === null || b0 === null || b1 === null) continue;
    if (a0 <= b0 && a1 > b1) return true;
  }
  return false;
}

/** Wie `crossedAbove`, nur von oben nach unten. */
export function crossedBelow(a: Series, b: Series | number, days: number): boolean {
  const neg = (s: Series): Series => s.map((v) => (v === null ? null : -v));
  return crossedAbove(neg(a), typeof b === 'number' ? -b : neg(b), days);
}
