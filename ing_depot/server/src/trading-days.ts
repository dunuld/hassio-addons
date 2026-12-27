/**
 * Börsentage nach dem Xetra-Handelskalender: Montag bis Freitag ohne die bundesweit geltenden
 * Handelsfeiertage (Neujahr, Karfreitag, Ostermontag, 1. Mai, 24.–26.12. und Silvester).
 */

const DAY_MS = 86_400_000;

const toIso = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const toMs = (iso: string): number => Date.parse(`${iso}T00:00:00Z`);

/** Ostersonntag (gregorianisch, Algorithmus nach Meeus/Jones/Butcher) als ISO-Datum. */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const holidayCache = new Map<number, Set<string>>();

/** Handelsfeiertage der Börse Frankfurt (Xetra) eines Jahres. */
function holidays(year: number): Set<string> {
  let days = holidayCache.get(year);
  if (!days) {
    const easter = toMs(easterSunday(year));
    days = new Set([
      ...['01-01', '05-01', '12-24', '12-25', '12-26', '12-31'].map((d) => `${year}-${d}`),
      toIso(easter - 2 * DAY_MS),
      toIso(easter + DAY_MS),
    ]);
    holidayCache.set(year, days);
  }
  return days;
}

/** Ist der Tag ein Börsentag (Mo–Fr, kein Handelsfeiertag)? */
export function isTradingDay(iso: string): boolean {
  const weekday = new Date(toMs(iso)).getUTCDay();
  return weekday !== 0 && weekday !== 6 && !holidays(Number(iso.slice(0, 4))).has(iso);
}

/**
 * Anzahl der Börsentage nach `from` bis einschließlich `to` – das Alter eines Kurses vom Tag `from`
 * am Tag `to`. Ein Kurs vom Freitag ist am folgenden Montag also einen Börsentag alt.
 */
export function tradingDaysBetween(from: string, to: string): number {
  let count = 0;
  for (let ms = toMs(from) + DAY_MS, end = toMs(to); ms <= end; ms += DAY_MS) {
    if (isTradingDay(toIso(ms))) count++;
  }
  return count;
}

/** Tage von `from` bis `to` (ISO-Daten) */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
