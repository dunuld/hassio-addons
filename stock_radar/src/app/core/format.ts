import type { Rating } from '../../../shared/api-types';

const number = (value: number, digits: number): string =>
  value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Kurs mit Währung, z. B. „1.234,50 EUR“; `–` ohne Wert. */
export function formatPrice(value: number | null | undefined, currency = ''): string {
  if (value === null || value === undefined) return '–';
  return `${number(value, value >= 1000 ? 2 : value < 1 ? 4 : 2)} ${currency}`.trim();
}

/** Prozentwert mit Vorzeichen, z. B. „+1,2 %“; `–` ohne Wert. */
export function formatPct(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined) return '–';
  const sign = value > 0 ? '+' : '';
  return `${sign}${number(value, digits)} %`;
}

/** Zahl ohne Einheit; `–` ohne Wert. */
export function formatNumber(value: number | null | undefined, digits = 1): string {
  return value === null || value === undefined ? '–' : number(value, digits);
}

/** Zeitpunkt (ISO) als „18.12.2026, 14:05“; `–` ohne Wert. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '–';
  return new Date(iso).toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** ISO-Datum als „18.12.2026“. */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

export const RATING_LABELS: Record<Rating, string> = {
  strong: 'Starke Chance',
  good: 'Chance',
  neutral: 'Neutral',
  weak: 'Schwach',
};

/** CSS-Klasse für positive/negative Veränderungen */
export const trendClass = (value: number | null | undefined): string =>
  value === null || value === undefined || value === 0 ? '' : value > 0 ? 'up' : 'down';
