import type { Analysis, Indicators, Rating, Signal } from '../../../shared/api-types.js';
import { bollinger, crossedAbove, crossedBelow, last, macd, rsi, sma } from './indicators.js';

/** Tagesdaten eines Kürzels (aufsteigend nach Datum). */
export interface Bar {
  date: string;
  close: number;
  volume: number | null;
}

export interface AnalyzeInput {
  symbol: string;
  name: string;
  currency: string;
  bars: Bar[];
}

/** Mindestanzahl Börsentage für eine Analyse (RSI, MACD, Bollinger) */
export const MIN_BARS = 35;
/** Börsentage pro Jahr bzw. Monat */
const YEAR = 252;
const MONTH = 21;

const round = (value: number | null, digits = 2): number | null =>
  value === null || !Number.isFinite(value)
    ? null
    : Math.round(value * 10 ** digits) / 10 ** digits;

const pct = (from: number | null | undefined, to: number): number | null =>
  from === null || from === undefined || from === 0 ? null : ((to - from) / from) * 100;

const fmt = (value: number, digits = 1): string =>
  value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Einstufung eines Scores */
export function ratingFor(score: number): Rating {
  if (score >= 75) return 'strong';
  if (score >= 60) return 'good';
  if (score >= 40) return 'neutral';
  return 'weak';
}

/**
 * Bewertet ein Kürzel anhand klassischer technischer Signale. Der Score startet neutral bei 50;
 * jedes Signal verschiebt ihn um sein Gewicht, das Ergebnis wird auf 0–100 begrenzt.
 *
 * Die Gewichte sind Faustregeln und keine Prognose – sie ordnen die Watchlist danach, wo gerade
 * mehrere als günstig geltende Einstiegsmuster zusammenkommen.
 */
export function analyze(input: AnalyzeInput): Analysis | null {
  const bars = input.bars.filter((b) => Number.isFinite(b.close) && b.close > 0);
  if (bars.length < MIN_BARS) return null;

  const closes = bars.map((b) => b.close);
  const price = closes[closes.length - 1]!;
  const sma20 = sma(closes, 20);
  const sma50 = sma(closes, 50);
  const sma200 = sma(closes, 200);
  const rsi14 = rsi(closes, 14);
  const macdResult = macd(closes);
  const bands = bollinger(closes);

  const yearCloses = closes.slice(-YEAR);
  const high52w = Math.max(...yearCloses);
  const low52w = Math.min(...yearCloses);
  // Das Hoch vor dem heutigen Tag – für den Ausbruch
  const priorHigh = yearCloses.length > 1 ? Math.max(...yearCloses.slice(0, -1)) : null;

  const volumes = bars.slice(-21).map((b) => b.volume);
  const lastVolume = volumes[volumes.length - 1] ?? null;
  const prevVolumes = volumes.slice(0, -1).filter((v): v is number => v !== null && v > 0);
  const avgVolume =
    prevVolumes.length >= 10 ? prevVolumes.reduce((a, b) => a + b, 0) / prevVolumes.length : null;
  const volumeRatio = lastVolume !== null && avgVolume ? lastVolume / avgVolume : null;

  const indicators: Indicators = {
    rsi14: round(last(rsi14), 1),
    sma20: round(last(sma20)),
    sma50: round(last(sma50)),
    sma200: round(last(sma200)),
    macd: round(last(macdResult.macd), 4),
    macdSignal: round(last(macdResult.signal), 4),
    bollingerLower: round(last(bands.lower)),
    bollingerUpper: round(last(bands.upper)),
    high52w: round(high52w),
    low52w: round(low52w),
    fromHighPct: round(pct(high52w, price), 1),
    change1dPct: round(pct(closes[closes.length - 2], price)),
    change1mPct: round(pct(closes[closes.length - 1 - MONTH], price), 1),
    change1yPct: round(
      closes.length > YEAR ? pct(closes[closes.length - 1 - YEAR], price) : null,
      1,
    ),
    volumeRatio: round(volumeRatio),
  };

  const signals: Signal[] = [];
  const add = (id: string, label: string, detail: string, weight: number): void => {
    signals.push({ id, label, detail, weight, direction: weight >= 0 ? 'bullish' : 'bearish' });
  };

  const r = last(rsi14);
  const s50 = last(sma50);
  const s200 = last(sma200);
  const uptrend = s50 !== null && s200 !== null && price > s200 && s50 > s200;
  const downtrend = s50 !== null && s200 !== null && price < s200 && s50 < s200;

  // ---- Trend ----
  if (crossedAbove(sma50, sma200, 10)) {
    add(
      'golden_cross',
      'Golden Cross',
      'Der 50-Tage-Durchschnitt hat in den letzten zwei Wochen den 200-Tage-Durchschnitt nach oben gekreuzt.',
      15,
    );
  } else if (crossedBelow(sma50, sma200, 10)) {
    add(
      'death_cross',
      'Death Cross',
      'Der 50-Tage-Durchschnitt ist in den letzten zwei Wochen unter den 200-Tage-Durchschnitt gefallen.',
      -15,
    );
  }
  if (uptrend) {
    add(
      'uptrend',
      'Aufwärtstrend',
      `Kurs und 50-Tage-Linie liegen über der 200-Tage-Linie (${fmt(s200!, 2)}).`,
      8,
    );
    const distance = pct(s50, price)!;
    if (distance >= -3 && distance <= 1.5 && r !== null && r < 55) {
      add(
        'pullback',
        'Rücksetzer im Aufwärtstrend',
        `Der Kurs ist an die 50-Tage-Linie zurückgekommen (${fmt(distance)} %), RSI ${fmt(r)}.`,
        12,
      );
    }
  } else if (downtrend) {
    add(
      'downtrend',
      'Abwärtstrend',
      `Kurs und 50-Tage-Linie liegen unter der 200-Tage-Linie (${fmt(s200!, 2)}).`,
      -12,
    );
  }

  // ---- Momentum (RSI, MACD) ----
  if (r !== null && r < 30) {
    add('rsi_oversold', 'RSI überverkauft', `RSI(14) bei ${fmt(r)} – unter 30.`, 12);
  } else if (crossedAbove(rsi14, 30, 5)) {
    add(
      'rsi_recovery',
      'RSI dreht nach oben',
      `RSI(14) hat die 30 in den letzten Tagen von unten überschritten (jetzt ${fmt(r!)}).`,
      10,
    );
  } else if (r !== null && r > 70) {
    add('rsi_overbought', 'RSI überkauft', `RSI(14) bei ${fmt(r)} – über 70.`, -10);
  }
  if (crossedAbove(macdResult.macd, macdResult.signal, 3)) {
    add(
      'macd_cross',
      'MACD-Kaufsignal',
      'Die MACD-Linie hat in den letzten drei Tagen die Signallinie nach oben gekreuzt.',
      8,
    );
  } else if (crossedBelow(macdResult.macd, macdResult.signal, 3)) {
    add(
      'macd_cross_down',
      'MACD-Verkaufssignal',
      'Die MACD-Linie hat in den letzten drei Tagen die Signallinie nach unten gekreuzt.',
      -6,
    );
  }

  // ---- Volatilität, Ausbruch, Volumen ----
  const lower = last(bands.lower);
  if (lower !== null && price <= lower) {
    add(
      'bollinger_lower',
      'Unteres Bollinger-Band',
      `Der Kurs liegt auf oder unter dem unteren Bollinger-Band (${fmt(lower, 2)}).`,
      6,
    );
  }
  if (
    closes.length >= YEAR / 2 &&
    priorHigh !== null &&
    price > priorHigh &&
    volumeRatio !== null &&
    volumeRatio >= 1.5
  ) {
    add(
      'breakout',
      'Ausbruch auf 52-Wochen-Hoch',
      `Neues Jahreshoch mit ${fmt(volumeRatio)}-fachem Durchschnittsvolumen.`,
      10,
    );
  } else if (volumeRatio !== null && volumeRatio >= 2 && (indicators.change1dPct ?? 0) > 0) {
    add(
      'volume_spike',
      'Kaufvolumen',
      `Steigender Kurs bei ${fmt(volumeRatio)}-fachem Durchschnittsvolumen.`,
      5,
    );
  }
  const change1m = indicators.change1mPct;
  if (change1m !== null && change1m <= -20) {
    add(
      'falling_knife',
      'Starker Einbruch',
      `${fmt(change1m)} % in einem Monat – der Abwärtsdruck ist hoch.`,
      -8,
    );
  }

  const raw = 50 + signals.reduce((sum, s) => sum + s.weight, 0);
  const score = Math.max(0, Math.min(100, Math.round(raw)));
  signals.sort((a, b) => b.weight - a.weight);

  return {
    symbol: input.symbol,
    name: input.name,
    currency: input.currency,
    price: round(price, 4)!,
    date: bars[bars.length - 1]!.date,
    score,
    rating: ratingFor(score),
    signals,
    indicators,
  };
}
