import type { InitialMonth } from '../../../shared/api-types';

export interface YearMonth {
  year: number;
  /** 1–12 */
  month: number;
}

/**
 * Verschiebt einen Monat um `delta` Monate. Rechnet über einen Monatsindex (Jahr × 12 + Monat)
 * statt über `Date#setMonth`, das am 29.–31. in den Folgemonat überläuft.
 */
export function addMonths({ year, month }: YearMonth, delta: number): YearMonth {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (((index % 12) + 12) % 12) + 1 };
}

/**
 * Monat, mit dem eine Ansicht öffnet: der aktuelle oder der letzte (abgeschlossene) Monat
 * (im Januar der Dezember des Vorjahres).
 */
export function initialYearMonth(initialMonth: InitialMonth, now = new Date()): YearMonth {
  const current = { year: now.getFullYear(), month: now.getMonth() + 1 };
  return initialMonth === 'previous' ? addMonths(current, -1) : current;
}

/** `YYYY-MM`, z. B. für `<input type="month">`. */
export function toIsoMonth({ year, month }: YearMonth): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}
