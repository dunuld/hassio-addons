/**
 * Reine Rechenlogik der Zeiterfassung (ohne Datenbank, ohne Datum-Bibliotheken).
 * Wird vom Backend genutzt und vom Frontend für Anzeige und Formatierung.
 */
import type {
  ClockTime,
  DayCalculation,
  DayType,
  DayWarning,
  IsoDate,
  VacationAccount,
  Weekday,
} from './api-types.js';
import { WEEKDAYS } from './api-types.js';

export const QUARTER_MINUTES = 15;
/** Höchstgrenze der täglichen Arbeitszeit nach § 3 ArbZG */
export const MAX_DAILY_MINUTES = 10 * 60;

/** Pausenstufen nach § 4 ArbZG, absteigend: über `overMinutes` Arbeit → `breakMinutes` Pause */
export const BREAK_RULES: readonly { overMinutes: number; breakMinutes: number }[] = [
  { overMinutes: 9 * 60, breakMinutes: 45 },
  { overMinutes: 6 * 60, breakMinutes: 30 },
];

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;
/** Ende eines Stempels: `00:00`–`47:59`, ab `24:00` = nach Mitternacht (Folgetag) */
const STAMP_END = /^([0-3]\d|4[0-7]):([0-5]\d)$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isClockTime(value: unknown): value is ClockTime {
  return typeof value === 'string' && CLOCK.test(value);
}

/** Ende eines Stempels, auch nach Mitternacht (`24:00`–`47:59` = Folgetag). */
export function isStampEnd(value: unknown): value is ClockTime {
  return typeof value === 'string' && STAMP_END.test(value);
}

export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string') return false;
  const m = DATE.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1;
}

/** `'08:15'` → 495 */
export function clockToMinutes(time: ClockTime): number {
  const [h, m] = time.split(':');
  return Number(h) * 60 + Number(m);
}

/** 495 → `'08:15'` */
export function minutesToClock(minutes: number): ClockTime {
  const m = Math.max(0, Math.min(24 * 60 - 1, Math.round(minutes)));
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Minuten → `HH:MM` ohne Begrenzung auf einen Tag (z. B. 1470 → `'24:30'`). */
function clockFromMinutes(minutes: number): ClockTime {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** Minuten eines Tages = 24 h */
export const DAY_MINUTES = 24 * 60;

/** Liegt das Stempel-Ende nach Mitternacht (`24:00` oder später)? */
export function isNextDayEnd(end: ClockTime): boolean {
  return clockToMinutes(end) >= DAY_MINUTES;
}

/**
 * Ende eines Stempels aus einer Uhrzeit (`HH:MM`): Liegt sie vor dem Kommen, ist der Folgetag
 * gemeint (`'22:00'`, `'00:30'` → `'24:30'`). Gleich oder später bleibt unverändert.
 */
export function stampEndFor(start: ClockTime, time: ClockTime): ClockTime {
  const minutes = clockToMinutes(time);
  return minutes < clockToMinutes(start) ? clockFromMinutes(minutes + DAY_MINUTES) : time;
}

/** Uhrzeit eines Stempel-Endes ohne Folgetag: `'24:30'` → `'00:30'` */
export function stampEndClock(end: ClockTime): ClockTime {
  return minutesToClock(clockToMinutes(end) % DAY_MINUTES);
}

/** Anzeige eines Stempel-Endes: `'24:30'` → `'00:30 (+1)'` */
export function formatStampEnd(end: ClockTime): string {
  return isNextDayEnd(end) ? `${stampEndClock(end)} (+1)` : end;
}

/** Dauer als `h:mm`, mit Vorzeichen bei `signed` (z. B. `+1:05`, `-0:30`). */
export function formatDuration(minutes: number, signed = false): string {
  const abs = Math.abs(Math.round(minutes));
  const text = `${Math.floor(abs / 60)}:${String(abs % 60).padStart(2, '0')}`;
  if (minutes < 0 && abs > 0) return `-${text}`;
  return signed ? `+${text}` : text;
}

/** Viertelstunden als Dezimalstunden, z. B. 7 → `'1,75'` */
export function formatQuarters(quarters: number): string {
  return (quarters / 4).toLocaleString('de-DE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** Minuten → auf Viertelstunden gerundet (kaufmännisch). */
export function minutesToQuarters(minutes: number): number {
  return Math.round(Math.max(0, minutes) / QUARTER_MINUTES);
}

// ---------- Datum ----------

function parseDate(date: IsoDate): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!));
}

function formatDate(d: Date): IsoDate {
  return d.toISOString().slice(0, 10);
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const d = parseDate(date);
  d.setUTCDate(d.getUTCDate() + days);
  return formatDate(d);
}

export function weekdayOf(date: IsoDate): Weekday {
  // getUTCDay: 0 = Sonntag
  return WEEKDAYS[(parseDate(date).getUTCDay() + 6) % 7]!;
}

/** Montag der Woche, in der `date` liegt. */
export function startOfWeek(date: IsoDate): IsoDate {
  return addDays(date, -WEEKDAYS.indexOf(weekdayOf(date)));
}

export function startOfMonth(date: IsoDate): IsoDate {
  return `${date.slice(0, 7)}-01`;
}

export function endOfMonth(date: IsoDate): IsoDate {
  const d = parseDate(startOfMonth(date));
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return formatDate(d);
}

/** Anzahl Tage von `from` bis `to` (`to` − `from`, negativ wenn `to` früher liegt). */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / 86_400_000);
}

/** Erster Tag des Quartals, in dem `date` liegt. */
export function startOfQuarter(date: IsoDate): IsoDate {
  const month = Math.floor((Number(date.slice(5, 7)) - 1) / 3) * 3 + 1;
  return `${date.slice(0, 4)}-${String(month).padStart(2, '0')}-01`;
}

/** Letzter Tag des Quartals, in dem `date` liegt. */
export function endOfQuarter(date: IsoDate): IsoDate {
  const start = startOfQuarter(date);
  return endOfMonth(
    `${start.slice(0, 5)}${String(Number(start.slice(5, 7)) + 2).padStart(2, '0')}-01`,
  );
}

/** Alle Tage von `from` bis `to` (jeweils einschließlich). */
export function dateRange(from: IsoDate, to: IsoDate): IsoDate[] {
  const days: IsoDate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  return days;
}

/** Lokales Datum eines `Date` als `YYYY-MM-DD`. */
export function localIsoDate(d: Date): IsoDate {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

export function localClockTime(d: Date): ClockTime {
  return minutesToClock(d.getHours() * 60 + d.getMinutes());
}

const zonedFormats = new Map<string, Intl.DateTimeFormat>();

function zonedParts(d: Date, timeZone: string): Record<string, string> {
  let format = zonedFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    zonedFormats.set(timeZone, format);
  }
  const parts: Record<string, string> = {};
  for (const { type, value } of format.formatToParts(d)) parts[type] = value;
  return parts;
}

/** Datum eines Zeitpunkts in der IANA-Zeitzone `timeZone` als `YYYY-MM-DD`. */
export function zonedIsoDate(d: Date, timeZone: string): IsoDate {
  const p = zonedParts(d, timeZone);
  return `${p['year']}-${p['month']}-${p['day']}`;
}

/** Uhrzeit eines Zeitpunkts in der IANA-Zeitzone `timeZone` als `HH:MM`. */
export function zonedClockTime(d: Date, timeZone: string): ClockTime {
  const p = zonedParts(d, timeZone);
  return `${p['hour']}:${p['minute']}`;
}

// ---------- Tagesberechnung ----------

export interface StampPair {
  start: ClockTime;
  end: ClockTime | null;
}

export interface DayCalcOptions {
  /** Fehlende gesetzliche Pause automatisch abziehen */
  autoBreak: boolean;
  /**
   * Ende für einen laufenden Stempel (aktuelle Uhrzeit, für heute; für gestern nach Mitternacht
   * als `24:00`–`47:59`)
   */
  openEnd?: ClockTime | null;
}

/** Gesetzlich vorgeschriebene Pause für eine Arbeitszeit (ohne Pausen). */
export function requiredBreak(workMinutes: number): number {
  return BREAK_RULES.find((rule) => workMinutes > rule.overMinutes)?.breakMinutes ?? 0;
}

/**
 * Berechnet Brutto-, Pausen- und Nettozeit eines Tages. Stempel-Enden ab `24:00` liegen nach
 * Mitternacht und zählen vollständig zum Tag des Kommens.
 *
 * Fehlt Pause, wird höchstens so viel abgezogen, dass die jeweilige Schwelle nicht
 * unterschritten wird (6:10 h ohne Pause → 6:00 h, nicht 5:40 h). Die Stufen werden
 * absteigend geprüft, damit z. B. 9:10 h ohne Pause korrekt auf 8:40 h kommen.
 */
export function calculateDay(
  stamps: readonly StampPair[],
  options: DayCalcOptions,
): DayCalculation {
  const warnings: DayWarning[] = [];
  const intervals = stamps
    .map((s) => {
      const end = s.end ?? options.openEnd ?? null;
      if (s.end === null && !options.openEnd) warnings.push('MISSING_END');
      return end === null
        ? null
        : {
            start: clockToMinutes(s.start),
            end: Math.max(clockToMinutes(s.start), clockToMinutes(end)),
          };
    })
    .filter((i): i is { start: number; end: number } => i !== null)
    .sort((a, b) => a.start - b.start);

  if (intervals.length === 0) {
    return {
      grossMinutes: 0,
      breakTakenMinutes: 0,
      breakRequiredMinutes: 0,
      breakDeductedMinutes: 0,
      netMinutes: 0,
      warnings: [...new Set(warnings)],
    };
  }

  const worked = intervals.reduce((sum, i) => sum + (i.end - i.start), 0);
  const gross = intervals.at(-1)!.end - intervals[0]!.start;
  const taken = Math.max(0, gross - worked);

  let net = worked;
  let deducted = 0;
  for (const rule of BREAK_RULES) {
    if (net <= rule.overMinutes) continue;
    const missing = rule.breakMinutes - (taken + deducted);
    if (missing <= 0) continue;
    const deduction = Math.min(missing, net - rule.overMinutes);
    deducted += deduction;
    net -= deduction;
  }

  const required = requiredBreak(net);
  if (!options.autoBreak) {
    if (deducted > 0) warnings.push('BREAK_TOO_SHORT');
    net = worked;
    deducted = 0;
  }
  if (net > MAX_DAILY_MINUTES) warnings.push('OVER_10H');

  return {
    grossMinutes: gross,
    breakTakenMinutes: taken,
    breakRequiredMinutes: options.autoBreak ? required : requiredBreak(worked),
    breakDeductedMinutes: deducted,
    netMinutes: net,
    warnings: [...new Set(warnings)],
  };
}

// ---------- Soll ----------

export interface ScheduleLike {
  validFrom: IsoDate;
  weeklyMinutes: number;
  workdays: readonly Weekday[];
}

/**
 * Gültiger Eintrag für ein Datum (jüngster mit `validFrom <= date`), z. B. Arbeitszeitmodell oder
 * Urlaubsanspruch.
 */
export function scheduleFor<T extends { validFrom: IsoDate }>(
  schedules: readonly T[],
  date: IsoDate,
): T | null {
  let found: T | null = null;
  for (const s of schedules) {
    if (s.validFrom <= date && (!found || s.validFrom > found.validFrom)) found = s;
  }
  return found;
}

/** Regelarbeitszeit eines Wochentags laut Modell (ohne Tagesart). */
export function baseTargetMinutes(schedule: ScheduleLike, weekday: Weekday): number {
  if (!schedule.workdays.includes(weekday) || schedule.workdays.length === 0) return 0;
  return Math.round(schedule.weeklyMinutes / schedule.workdays.length);
}

/** Umfang eines Tages (#81) */
export interface DayScope {
  /** Halber Tag (Urlaub, Gleittag, Feiertag): die andere Hälfte wird normal gearbeitet */
  halfDay?: boolean;
  /** Das Datum ist laut Einstellung ein halber Feiertag (24.12./31.12.) */
  halfHoliday?: boolean;
}

/** Halbes Regelsoll (kaufmännisch gerundet), z. B. 481 → 241 */
export function halfTarget(baseTarget: number): number {
  return Math.round(baseTarget / 2);
}

/**
 * Soll eines Tages: Urlaub, Krank und Feiertag haben Soll 0 (keine Minusstunden),
 * ein Gleittag behält sein Soll und baut so Überstunden ab.
 *
 * Halbe Tage (#81): Ein halber Urlaubstag bzw. Feiertag hat das halbe Regelsoll, die andere
 * Hälfte wird normal gearbeitet. Ein halber Gleittag behält wie jeder Gleittag sein Soll. An einem
 * halben Feiertag (24.12./31.12.) ist die eine Hälfte schon frei: Arbeitstag und Gleittag haben
 * dort das halbe Regelsoll, Urlaub (ganz oder halb) deckt die andere Hälfte ab (Soll 0).
 */
export function targetMinutes(dayType: DayType, baseTarget: number, scope: DayScope = {}): number {
  const off = halfTarget(baseTarget);
  // Der halbe Feiertag selbst ist ein halber Feiertag – nicht noch einmal halbieren.
  const regular = scope.halfHoliday && dayType !== 'holiday' ? baseTarget - off : baseTarget;
  switch (dayType) {
    case 'work':
    case 'flex':
      return regular;
    case 'vacation':
    case 'holiday':
      return scope.halfDay ? Math.max(0, regular - off) : 0;
    default:
      return 0;
  }
}

/** Halbe Feiertage, die sich einstellen lassen (`MM-DD` → Name) */
export const HALF_HOLIDAYS: Readonly<Record<string, string>> = {
  '12-24': 'Heiligabend',
  '12-31': 'Silvester',
};

/** Name des halben Feiertags an `date` (24.12./31.12.) oder `null` – ohne Einstellung/Arbeitstag. */
export function halfHolidayName(date: IsoDate): string | null {
  return HALF_HOLIDAYS[date.slice(5)] ?? null;
}

// ---------- Urlaub ----------

/** Rundet kaufmännisch auf halbe Tage (27,4 → 27,5; 24,67 → 24,5). */
export function roundHalfDays(days: number): number {
  return Math.round(days * 2) / 2;
}

/** Tage mit Komma und höchstens einer Nachkommastelle, z. B. 27,5 → `'27,5'`, 3 → `'3'`. */
export function formatDays(days: number): string {
  return days.toLocaleString('de-DE', { maximumFractionDigits: 1 });
}

/**
 * Wie viele Tage ein Tag vom Urlaubskonto abzieht: Urlaub an einem Arbeitstag laut Modell zählt
 * 1, Urlaub an arbeitsfreien Tagen und gesetzlichen Feiertagen 0. Ein halber Urlaubstag und
 * Urlaub an einem halben Feiertag (24.12./31.12., die andere Hälfte ist frei) zählen 0,5 (#81).
 */
export function vacationDayValue(
  dayType: DayType,
  isWorkday: boolean,
  isHoliday: boolean,
  scope: DayScope = {},
): number {
  if (dayType !== 'vacation' || !isWorkday || isHoliday) return 0;
  return scope.halfDay || scope.halfHoliday ? 0.5 : 1;
}

export interface EntitlementLike {
  validFrom: IsoDate;
  daysPerYear: number;
}

/**
 * Urlaubsanspruch eines Kalenderjahres: Jeder Monat zählt 1/12 des Jahresurlaubs, der am
 * Monatsletzten gilt (Monate ohne gültigen Anspruch zählen 0). Gilt das ganze Jahr derselbe
 * Anspruch, ergibt das genau den Jahresurlaub; sonst wird auf halbe Tage gerundet.
 */
export function yearlyEntitlement(entitlements: readonly EntitlementLike[], year: number): number {
  let sum = 0;
  for (let month = 1; month <= 12; month++) {
    const monthEnd = endOfMonth(`${year}-${String(month).padStart(2, '0')}-01`);
    sum += (scheduleFor(entitlements, monthEnd)?.daysPerYear ?? 0) / 12;
  }
  return roundHalfDays(sum);
}

/** Urlaubstag mit seinem Wert laut {@link vacationDayValue} */
export interface VacationUse {
  date: IsoDate;
  days: number;
}

export interface VacationAccountInput {
  year: number;
  /** Stichtag: Urlaub bis einschließlich `asOf` gilt als genommen, danach als geplant */
  asOf: IsoDate;
  entitlementDays: number;
  /** Resturlaub zum Start: ersetzt den Jahresanspruch, Urlaub vor `from` ist darin schon abgezogen */
  opening?: { from: IsoDate; days: number } | null;
  carryover: { days: number; expiresOn: IsoDate | null } | null;
  uses: readonly VacationUse[];
}

/**
 * Urlaubskonto eines Jahres. Urlaub verbraucht in zeitlicher Reihenfolge zuerst den Übertrag,
 * solange er nicht verfallen ist (Tage bis einschließlich Verfallsdatum), danach den
 * Jahresanspruch. Was vom Übertrag nach dem Verfallsdatum übrig ist, verfällt.
 */
export function vacationAccount(input: VacationAccountInput): VacationAccount {
  const opening = input.opening ?? null;
  const entitlementDays = opening?.days ?? input.entitlementDays;
  const uses = opening ? input.uses.filter((u) => u.date >= opening.from) : input.uses;
  const carryover = input.carryover?.days ?? 0;
  const expiresOn = input.carryover?.expiresOn ?? null;
  let carryLeft = carryover;
  let taken = 0;
  let planned = 0;
  for (const use of [...uses].sort((a, b) => a.date.localeCompare(b.date))) {
    if (expiresOn === null || use.date <= expiresOn) carryLeft -= Math.min(carryLeft, use.days);
    if (use.date <= input.asOf) taken += use.days;
    else planned += use.days;
  }
  const expired = expiresOn !== null && input.asOf > expiresOn ? carryLeft : 0;
  return {
    year: input.year,
    asOf: input.asOf,
    entitlementDays,
    openingFrom: opening?.from ?? null,
    carryoverDays: carryover,
    carryoverExpiresOn: expiresOn,
    carryoverExpiredDays: expired,
    carryoverOpenDays: carryLeft - expired,
    takenDays: taken,
    plannedDays: planned,
    remainingDays: entitlementDays + carryover - expired - taken - planned,
  };
}
