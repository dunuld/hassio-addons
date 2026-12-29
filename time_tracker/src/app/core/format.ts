import type { DayType, DayWarning, Location, Weekday } from '../../../shared/api-types';

export {
  formatDays,
  formatDuration,
  formatQuarters,
  formatStampEnd,
  isNextDayEnd,
  localClockTime,
  localIsoDate,
  stampEndClock,
  stampEndFor,
} from '../../../shared/time-calc';

export const DAY_TYPE_LABELS: Record<DayType, string> = {
  work: 'Arbeitstag',
  vacation: 'Urlaub',
  sick: 'Krank',
  holiday: 'Feiertag',
  flex: 'Gleittag',
};

/** Tagesart mit Umfang, z. B. `Urlaub` oder `½ Urlaub` (#81) */
export function dayTypeLabel(dayType: DayType, halfDay = false): string {
  return `${halfDay ? '½ ' : ''}${DAY_TYPE_LABELS[dayType]}`;
}

export const LOCATION_LABELS: Record<Location, string> = {
  home: '🏠 Home Office',
  office: '🏢 Office',
};

export const LOCATION_ICONS: Record<Location, string> = { home: '🏠', office: '🏢' };

export const WEEKDAY_LABELS: Record<Weekday, string> = {
  mon: 'Mo',
  tue: 'Di',
  wed: 'Mi',
  thu: 'Do',
  fri: 'Fr',
  sat: 'Sa',
  sun: 'So',
};

export const WARNING_LABELS: Record<DayWarning, string> = {
  BREAK_TOO_SHORT: 'Gesetzliche Pause nicht eingehalten',
  OVER_10H: 'Mehr als 10 Stunden gearbeitet',
  MISSING_END: 'Ausstempeln vergessen',
};

/** `2026-11-10` → `10.11.2026` */
export function formatDate(date: string): string {
  const [y, m, d] = date.split('-');
  return `${d}.${m}.${y}`;
}

/** `2026-11-10` → `Di, 10.11.2026` */
export function formatDateLong(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString('de-DE', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

/** `2026-11` → `November 2026` */
export function formatMonth(date: string): string {
  return new Date(`${date.slice(0, 7)}-15T12:00:00`).toLocaleDateString('de-DE', {
    month: 'long',
    year: 'numeric',
  });
}

/** Stunden (Dezimal, Komma oder Punkt) → Minuten, z. B. `38,5` → 2310; ungültig → `null` */
export function parseHours(value: string | number): number | null {
  const n = typeof value === 'number' ? value : Number(String(value).replace(',', '.').trim());
  if (!Number.isFinite(n) || String(value).trim() === '') return null;
  return Math.round(n * 60);
}

/** Urlaubstage in halben Tagen (Komma oder Punkt), z. B. `27,5` → 27.5; ungültig → `null` */
export function parseDays(value: string | number): number | null {
  const n = typeof value === 'number' ? value : Number(String(value).replace(',', '.').trim());
  if (!Number.isFinite(n) || String(value).trim() === '' || !Number.isInteger(n * 2)) return null;
  return n;
}

/** `03-31` → `31.03.` */
export function formatMonthDay(monthDay: string): string {
  return `${monthDay.slice(3)}.${monthDay.slice(0, 2)}.`;
}

/**
 * Tag und Monat, z. B. `31.03.` oder `1.4` → `04-01`; leer → `null`; ungültig (auch 29.02., den
 * es nicht jedes Jahr gibt) → `undefined`
 */
export function parseMonthDay(value: string): string | null | undefined {
  if (value.trim() === '') return null;
  const match = /^(\d{1,2})\.\s*(\d{1,2})\.?$/.exec(value.trim());
  if (!match) return undefined;
  const [day, month] = [Number(match[1]), Number(match[2])];
  const date = new Date(Date.UTC(2001, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
  return date.toISOString().slice(5, 10);
}

/** Wie {@link parseDays}, leeres Feld → `null` (nicht angegeben); ungültig → `undefined` */
export function parseOptionalDays(value: string | number): number | null | undefined {
  return String(value).trim() === '' ? null : (parseDays(value) ?? undefined);
}
