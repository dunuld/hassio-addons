import {
  ABSENCE_TYPES,
  DAY_TYPES,
  HALF_DAY_TYPES,
  type HalfDayType,
  type AbsenceInput,
  type AbsenceType,
  LOCATIONS,
  WEEKDAYS,
  type DayType,
  type IsoDate,
  type Location,
  type ScheduleInput,
  type UserSettings,
  type VacationCarryoverInput,
  type VacationEntitlementInput,
  type Weekday,
} from '../../shared/api-types.js';
import { daysBetween, isClockTime, isIsoDate, isStampEnd } from '../../shared/time-calc.js';
import type { HolidayCalendar } from './holidays.js';
import { badRequest } from './http-error.js';

export function date(value: unknown, name = 'Datum'): IsoDate {
  if (!isIsoDate(value)) throw badRequest(`${name} ungültig (erwartet JJJJ-MM-TT)`);
  return value;
}

export function clock(value: unknown, name = 'Uhrzeit'): string {
  if (!isClockTime(value)) throw badRequest(`${name} ungültig (erwartet HH:MM)`);
  return value;
}

/** Ende eines Stempels: `HH:MM`, nach Mitternacht `24:00`–`47:59` (Folgetag). */
export function stampEnd(value: unknown, name = 'Gehen'): string {
  if (!isStampEnd(value))
    throw badRequest(`${name} ungültig (erwartet HH:MM, nach Mitternacht 24:00–47:59)`);
  return value;
}

export function bool(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') throw badRequest(`${name} muss true oder false sein`);
  return value;
}

export function int(value: unknown, name: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max)
    throw badRequest(`${name} muss eine Ganzzahl zwischen ${min} und ${max} sein`);
  return value;
}

export function text(value: unknown, name: string, max: number): string {
  if (typeof value !== 'string' || !value.trim()) throw badRequest(`${name} ist erforderlich`);
  if (value.trim().length > max)
    throw badRequest(`${name} darf höchstens ${max} Zeichen lang sein`);
  return value.trim();
}

/** Optionaler Text: leer/`null` → `null`. */
export function optionalText(value: unknown, name: string, max: number): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') throw badRequest(`${name} muss Text sein`);
  return value.trim() ? text(value, name, max) : null;
}

export function location(value: unknown): Location {
  if (!LOCATIONS.includes(value as Location)) throw badRequest('Ort muss home oder office sein');
  return value as Location;
}

export function dayType(value: unknown): DayType {
  if (!DAY_TYPES.includes(value as DayType)) throw badRequest('Ungültige Tagesart');
  return value as DayType;
}

/**
 * Umfang einer Tagesart: `true` = halber Tag, nur für Urlaub, Gleittag und Feiertag; fehlt =
 * ganzer Tag.
 */
export function halfDay(value: unknown, type: DayType | null): boolean {
  if (value === undefined || !bool(value, 'halfDay')) return false;
  if (!HALF_DAY_TYPES.includes(type as HalfDayType))
    throw badRequest('Halbe Tage gibt es nur für Urlaub, Gleittag und Feiertag');
  return true;
}

/** Abwesenheit für einen Zeitraum (höchstens `maxDays` Tage). */
export function absence(input: Partial<AbsenceInput>, maxDays: number): AbsenceInput {
  const from = date(input.from, 'Von');
  const to = date(input.to, 'Bis');
  if (to < from) throw badRequest('Bis muss am oder nach Von liegen');
  if (daysBetween(from, to) >= maxDays)
    throw badRequest(`Zeitraum darf höchstens ${maxDays} Tage lang sein`);
  if (!ABSENCE_TYPES.includes(input.dayType as AbsenceType))
    throw badRequest('Tagesart muss Urlaub, Krank oder Gleittag sein');
  const dayType = input.dayType as AbsenceType;
  const overwrite = input.overwrite === undefined ? false : bool(input.overwrite, 'overwrite');
  return { from, to, dayType, halfDay: halfDay(input.halfDay, dayType), overwrite };
}

export function workdays(value: unknown): Weekday[] {
  if (!Array.isArray(value) || value.some((d) => !WEEKDAYS.includes(d as Weekday)))
    throw badRequest('Ungültige Arbeitstage');
  // sortiert und ohne Duplikate
  return WEEKDAYS.filter((d) => value.includes(d));
}

const MAX_BALANCE = 10_000 * 60;

/** Persönliche Einstellungen; `partial` = nur gesetzte Felder prüfen (PATCH). */
export function settings(
  input: Partial<UserSettings>,
  holidays: HolidayCalendar,
  partial: boolean,
): Partial<UserSettings> {
  const has = (key: keyof UserSettings) => !partial || input[key] !== undefined;
  const out: Partial<UserSettings> = {};
  if (has('region')) {
    if (typeof input.region !== 'string' || !holidays.isValidRegion(input.region))
      throw badRequest('Unbekanntes Bundesland');
    out.region = input.region;
  }
  if (has('trackingStart')) out.trackingStart = date(input.trackingStart, 'Startdatum');
  if (has('openingBalanceMinutes'))
    out.openingBalanceMinutes = int(
      input.openingBalanceMinutes,
      'Anfangssaldo',
      -MAX_BALANCE,
      MAX_BALANCE,
    );
  // Beide optional: fehlen in Dateien vor Export-Format 3 (= nicht angegeben)
  if (has('openingVacationDays'))
    out.openingVacationDays = optionalVacationDays(input.openingVacationDays, 'Resturlaub');
  if (has('carryoverExpiry')) out.carryoverExpiry = optionalMonthDay(input.carryoverExpiry);
  if (has('autoBreak')) out.autoBreak = bool(input.autoBreak, 'autoBreak');
  if (has('defaultLocation')) out.defaultLocation = location(input.defaultLocation);
  // Optional: fehlt bei der Einrichtung und in Dateien vor Export-Format 4 (= aus)
  if (has('halfHolidays'))
    out.halfHolidays =
      input.halfHolidays === undefined ? false : bool(input.halfHolidays, 'halfHolidays');
  return out;
}

/** Kalenderjahr als Zahl oder Text (z. B. aus der URL). */
export function year(value: unknown, name = 'Jahr'): number {
  const n = typeof value === 'string' && /^\d{4}$/.test(value) ? Number(value) : value;
  return int(n, name, 1900, 2999);
}

/** Urlaubstage in halben Tagen (z. B. 27,5) zwischen 0 und 366. */
export function vacationDays(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value * 2) || value < 0 || value > 366)
    throw badRequest(`${name} muss zwischen 0 und 366 liegen (in halben Tagen)`);
  return value;
}

/** Jährlich wiederkehrender Tag `MM-DD` (ohne 29.02.); leer oder nicht gesetzt = `null`. */
export function optionalMonthDay(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  // 2001 ist kein Schaltjahr: Der Tag muss in jedem Jahr existieren.
  return date(`2001-${String(value)}`, 'Verfallsdatum').slice(5);
}

/** Wie {@link vacationDays}; `null` oder nicht gesetzt = nicht angegeben. */
export function optionalVacationDays(value: unknown, name: string): number | null {
  return value === null || value === undefined ? null : vacationDays(value, name);
}

export function vacationEntitlement(
  input: Partial<VacationEntitlementInput>,
): VacationEntitlementInput {
  return {
    validFrom: date(input.validFrom, 'Gültig ab'),
    daysPerYear: vacationDays(input.daysPerYear, 'Jahresurlaub'),
  };
}

/** Übertrag für das Jahr `forYear`; das Verfallsdatum muss in diesem Jahr liegen. */
export function vacationCarryover(
  input: Partial<VacationCarryoverInput>,
  forYear: number,
): VacationCarryoverInput {
  const expiresOn =
    input.expiresOn === null || input.expiresOn === undefined || input.expiresOn === ''
      ? null
      : date(input.expiresOn, 'Verfällt am');
  if (expiresOn !== null && Number(expiresOn.slice(0, 4)) !== forYear)
    throw badRequest(`Verfällt am muss im Jahr ${forYear} liegen`);
  return { days: vacationDays(input.days, 'Übertrag'), expiresOn };
}

export function schedule(input: Partial<ScheduleInput>): ScheduleInput {
  return {
    validFrom: date(input.validFrom, 'Gültig ab'),
    weeklyMinutes: int(input.weeklyMinutes, 'Wochenstunden (Minuten)', 0, 80 * 60),
    workdays: workdays(input.workdays),
  };
}
