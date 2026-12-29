/** Gemeinsame DTOs von Frontend (src/) und Backend (server/). */

export interface HealthResponse {
  status: 'ok';
  version: string;
}

export interface ApiError {
  error: string;
  /** Maschinenlesbarer Code, z. B. `NOT_FOUND` */
  code?: string;
}

/** Datum im Format `YYYY-MM-DD` */
export type IsoDate = string;
/** Uhrzeit im Format `HH:MM` */
export type ClockTime = string;

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export const WEEKDAYS: readonly Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export type Location = 'home' | 'office';
export const LOCATIONS: readonly Location[] = ['home', 'office'];

/** work = Arbeitstag, vacation = Urlaub, sick = Krank, holiday = Feiertag, flex = Gleittag */
export type DayType = 'work' | 'vacation' | 'sick' | 'holiday' | 'flex';
export const DAY_TYPES: readonly DayType[] = ['work', 'vacation', 'sick', 'holiday', 'flex'];

/** Tagesarten, die auch als halber Tag gelten können (#81) */
export type HalfDayType = Extract<DayType, 'vacation' | 'holiday' | 'flex'>;
export const HALF_DAY_TYPES: readonly HalfDayType[] = ['vacation', 'holiday', 'flex'];

// ---------- Benutzer & Einstellungen ----------

export interface UserSettings {
  /** Bundesland (ISO-3166-2 ohne Länderpräfix), z. B. `BY` */
  region: string;
  trackingStart: IsoDate;
  openingBalanceMinutes: number;
  /**
   * Am Tag `trackingStart` noch offene Urlaubstage (ohne separat erfassten Übertrag); ersetzt im
   * Startjahr den Jahresanspruch. `null` = nicht angegeben
   */
  openingVacationDays: number | null;
  /**
   * Letzter Tag (`MM-DD`), an dem der automatische Urlaubsübertrag im Folgejahr nutzbar ist;
   * `null` = verfällt nicht
   */
  carryoverExpiry: string | null;
  autoBreak: boolean;
  defaultLocation: Location;
  /**
   * 24.12. und 31.12. als halbe Feiertage: An Arbeitstagen gilt dort automatisch ein halber
   * Feiertag (halbes Soll). Fehlt beim Einrichten und in Dateien vor Export-Format 4 (= aus)
   */
  halfHolidays: boolean;
}

export interface User extends UserSettings {
  id: string;
  displayName: string;
}

export interface MeResponse {
  /** `null` = Benutzer muss die Ersteinrichtung durchlaufen */
  user: User | null;
  /** Name laut Home Assistant (Vorschlag für die Einrichtung) */
  haDisplayName: string;
  today: IsoDate;
}

export interface SetupInput extends Omit<UserSettings, 'halfHolidays'> {
  halfHolidays?: boolean;
  weeklyMinutes: number;
  workdays: Weekday[];
  /** Jahresurlaub, gültig ab 01.01. des Startjahres; fehlt/`null` = kein Anspruch hinterlegt */
  vacationDaysPerYear?: number | null;
}

export interface Schedule {
  id: number;
  validFrom: IsoDate;
  weeklyMinutes: number;
  workdays: Weekday[];
}

export type ScheduleInput = Omit<Schedule, 'id'>;

export interface Region {
  code: string;
  name: string;
}

// ---------- Tage, Stempel, Buchungen ----------

export interface TimeStamp {
  id: number;
  start: ClockTime;
  /**
   * `null` = noch eingestempelt. Ab `24:00` (bis `47:59`) liegt das Ende nach Mitternacht am
   * Folgetag, z. B. `24:30` = 00:30 Uhr; die Zeit zählt zum Tag des Kommens.
   */
  end: ClockTime | null;
}

export interface StampInput {
  start: ClockTime;
  /** Wie {@link TimeStamp.end}; höchstens 24 h nach Kommen */
  end: ClockTime | null;
}

/** Offener Stempel eines anderen Tages */
export interface OpenStamp {
  date: IsoDate;
  start: ClockTime;
}

export interface Booking {
  id: number;
  workPackageId: number;
  workPackageName: string;
  workPackageCode: string | null;
  projectId: number;
  projectName: string;
  projectCode: string | null;
  /** Anzahl Viertelstunden (1 = 0,25 h) */
  quarters: number;
  comment: string | null;
}

export interface BookingInput {
  workPackageId: number;
  quarters: number;
  comment?: string | null;
}

export type DayWarning =
  /** Gesetzliche Pause nicht eingehalten (nur ohne automatischen Abzug) */
  | 'BREAK_TOO_SHORT'
  /** Mehr als 10 h Nettoarbeitszeit */
  | 'OVER_10H'
  /** Vergangener Tag mit offenem Stempel */
  | 'MISSING_END';

export interface DayCalculation {
  /** Erstes Kommen bis letztes Gehen */
  grossMinutes: number;
  /** Summe der Lücken zwischen den Stempelpaaren */
  breakTakenMinutes: number;
  /** Gesetzlich vorgeschriebene Pause für diese Arbeitszeit */
  breakRequiredMinutes: number;
  /** Automatisch abgezogene (fehlende) Pause */
  breakDeductedMinutes: number;
  netMinutes: number;
  warnings: DayWarning[];
}

export interface DaySummary {
  date: IsoDate;
  weekday: Weekday;
  dayType: DayType;
  /** true = Tagesart manuell gesetzt (überschreibt die Automatik) */
  dayTypeManual: boolean;
  /**
   * Halber Tag (nur Urlaub, Gleittag und Feiertag): Die andere Hälfte wird normal gearbeitet. Auch
   * der automatische halbe Feiertag am 24.12./31.12. (falls eingestellt) ist ein halber Feiertag.
   */
  halfDay: boolean;
  /**
   * Name des gesetzlichen Feiertags im Bundesland des Benutzers bzw. des halben Feiertags
   * („Heiligabend“, „Silvester“), wenn 24.12./31.12. als halbe Feiertage eingestellt sind
   */
  holidayName: string | null;
  /** Der Tag ist laut Einstellung ein halber Feiertag (24.12./31.12. an einem Arbeitstag) */
  halfHoliday: boolean;
  location: Location | null;
  note: string | null;
  /** Tag liegt vor dem Startdatum oder vor dem ersten Arbeitszeitmodell */
  untracked: boolean;
  running: boolean;
  calc: DayCalculation;
  targetMinutes: number;
  /** Ist − Soll */
  diffMinutes: number;
  /** Nettozeit auf Viertelstunden gerundet */
  distributableQuarters: number;
  bookedQuarters: number;
}

export interface DayDetail extends DaySummary {
  stamps: TimeStamp[];
  bookings: Booking[];
  /**
   * Offener Stempel des Vortags: GEHEN an diesem Tag beendet ihn nach Mitternacht
   * (Arbeit über Mitternacht zählt zum Tag des Kommens).
   */
  previousDayOpen: OpenStamp | null;
}

export interface DayInput {
  /** `null` = automatisch (Feiertag laut Bundesland, sonst Arbeitstag) */
  dayType?: DayType | null;
  /**
   * Halber Tag – nur für Urlaub, Gleittag und Feiertag. Fehlt es, bleibt der Umfang erhalten,
   * solange sich die Tagesart nicht ändert; mit neuer Tagesart gilt ein ganzer Tag.
   */
  halfDay?: boolean;
  location?: Location | null;
  note?: string | null;
}

// ---------- Abwesenheit für einen Zeitraum ----------

/** Tagesarten, die sich für einen Zeitraum eintragen lassen */
export type AbsenceType = Extract<DayType, 'vacation' | 'sick' | 'flex'>;
export const ABSENCE_TYPES: readonly AbsenceType[] = ['vacation', 'sick', 'flex'];

export interface AbsenceInput {
  from: IsoDate;
  to: IsoDate;
  dayType: AbsenceType;
  /**
   * Halbe Tage (nur Urlaub und Gleittag): Stempel und Buchungen bleiben erhalten, da die andere
   * Hälfte gearbeitet wird
   */
  halfDay?: boolean;
  /**
   * true = Tage mit Stempeln oder Buchungen ebenfalls eintragen; deren Stempel und Buchungen
   * werden gelöscht. Ohne Bestätigung antwortet der Server mit 409 (`ABSENCE_CONFLICT`).
   */
  overwrite?: boolean;
}

/** Belegter Tag, an dem bereits Stempel oder Buchungen erfasst sind */
export interface AbsenceConflict {
  date: IsoDate;
  stamps: TimeStamp[];
  bookedQuarters: number;
}

/**
 * Vorschau (bzw. Ergebnis) einer Abwesenheit: Belegt werden nur Arbeitstage laut
 * Arbeitszeitmodell ab „Zeiterfassung ab“; Wochenenden, arbeitsfreie Tage und Feiertage bleiben
 * unverändert.
 */
export interface AbsencePreview {
  from: IsoDate;
  to: IsoDate;
  dayType: AbsenceType;
  halfDay: boolean;
  /** Belegte Arbeitstage */
  days: IsoDate[];
  /** Davon Tage mit Stempeln oder Buchungen */
  conflicts: AbsenceConflict[];
}

export interface Balance {
  /** Saldo inkl. Anfangssaldo bis einschließlich `asOf` */
  balanceMinutes: number;
  asOf: IsoDate;
}

export interface SummaryResponse {
  from: IsoDate;
  to: IsoDate;
  days: DaySummary[];
  totals: {
    targetMinutes: number;
    netMinutes: number;
    diffMinutes: number;
    homeDays: number;
    officeDays: number;
  };
}

// ---------- Urlaubskonto ----------

/** Jahresurlaub, gültig ab einem Datum (wie das Arbeitszeitmodell) */
export interface VacationEntitlement {
  id: number;
  validFrom: IsoDate;
  /** Urlaubstage pro Kalenderjahr (in halben Tagen, z. B. 27,5) */
  daysPerYear: number;
}

export type VacationEntitlementInput = Omit<VacationEntitlement, 'id'>;

/**
 * Von Hand eingetragener Übertrag, nutzbar im Jahr `year`; ersetzt den automatisch aus dem Vorjahr
 * berechneten
 */
export interface VacationCarryover {
  year: number;
  days: number;
  /** Letzter Tag, an dem der Übertrag genommen werden kann; `null` = verfällt nicht */
  expiresOn: IsoDate | null;
}

export type VacationCarryoverInput = Omit<VacationCarryover, 'year'>;

/** Urlaubskonto eines Kalenderjahres (alle Angaben in Tagen) */
export interface VacationAccount {
  year: number;
  /** Stichtag für genommen/geplant (heute) */
  asOf: IsoDate;
  /**
   * Jahresanspruch (anteilig nach Monaten, falls er sich im Jahr ändert) bzw. der Resturlaub zum
   * Start, wenn `openingFrom` gesetzt ist
   */
  entitlementDays: number;
  /** Start der Zeiterfassung, wenn das Konto mit dem Resturlaub zu diesem Tag beginnt */
  openingFrom: IsoDate | null;
  /** Übertrag aus dem Vorjahr */
  carryoverDays: number;
  carryoverExpiresOn: IsoDate | null;
  /** Verfallener, nicht genommener Übertrag (erst nach dem Verfallsdatum) */
  carryoverExpiredDays: number;
  /** Übertrag, der bis zum Verfallsdatum noch genommen werden kann (nicht genommen/geplant) */
  carryoverOpenDays: number;
  /** Urlaubstage bis einschließlich heute (halbe Tage zählen 0,5) */
  takenDays: number;
  /** Zukünftige Urlaubstage im Jahr */
  plannedDays: number;
  /** Anspruch + Übertrag − verfallen − genommen − geplant */
  remainingDays: number;
}

// ---------- Projekte & Arbeitspakete ----------

export interface WorkPackage {
  id: number;
  projectId: number;
  code: string | null;
  name: string;
  active: boolean;
  budgetQuarters: number | null;
  bookedQuarters: number;
}

export interface Project {
  id: number;
  code: string | null;
  name: string;
  active: boolean;
  bookedQuarters: number;
  packages: WorkPackage[];
}

export interface ProjectInput {
  code?: string | null;
  name?: string;
  active?: boolean;
}

export interface WorkPackageInput extends ProjectInput {
  budgetQuarters?: number | null;
}

// ---------- Auswertung je Projekt und Arbeitspaket ----------

/**
 * Prognose des Budgetverbrauchs bei gleichbleibendem Tempo: Tempo = bis heute gebuchte Zeit
 * geteilt durch die Kalenderwochen seit der ersten Buchung (mindestens eine Woche).
 */
export interface BudgetForecast {
  /** Erste Buchung auf das Arbeitspaket */
  firstBookingDate: IsoDate;
  /** Durchschnittlich gebuchte Viertelstunden je Kalenderwoche */
  quartersPerWeek: number;
  /** Voraussichtlicher Tag, an dem das Budget aufgebraucht ist; `null` = bereits aufgebraucht */
  exhaustedOn: IsoDate | null;
}

export interface ReportPackage {
  id: number;
  projectId: number;
  code: string | null;
  name: string;
  active: boolean;
  /** Gebuchte Viertelstunden im Zeitraum */
  quarters: number;
  budgetQuarters: number | null;
  /** Insgesamt gebuchte Viertelstunden (unabhängig vom Zeitraum) */
  bookedQuarters: number;
  /** Budget − verbraucht (negativ = überschritten); `null` = kein Budget */
  remainingQuarters: number | null;
  /** `null` = kein Budget oder noch keine Buchung bis heute */
  forecast: BudgetForecast | null;
}

export interface ReportProject {
  id: number;
  code: string | null;
  name: string;
  active: boolean;
  /** Gebuchte Viertelstunden im Zeitraum */
  quarters: number;
  packages: ReportPackage[];
}

export interface ProjectReport {
  from: IsoDate;
  to: IsoDate;
  /** Stichtag der Prognose (heute) */
  asOf: IsoDate;
  /** Alle gebuchten Viertelstunden im Zeitraum (Basis für die Anteile) */
  totalQuarters: number;
  projects: ReportProject[];
}

/** Einzelne Buchung mit Datum (Drill-down der Auswertung) */
export interface DatedBooking extends Booking {
  date: IsoDate;
}

// ---------- Export: Monatsbericht, CSV, Home Office ----------

/** Tag im Monatsbericht: Tageszusammenfassung mit erstem Kommen und letztem Gehen */
export interface MonthReportDay extends DaySummary {
  /** Erstes Kommen; `null` = keine Stempel */
  firstStart: ClockTime | null;
  /**
   * Letztes Gehen wie {@link TimeStamp.end} (ab `24:00` am Folgetag); `null` = keine Stempel
   * oder noch eingestempelt
   */
  lastEnd: ClockTime | null;
  /** Genommene und automatisch abgezogene Pause */
  breakMinutes: number;
}

/** Druckbarer Monatsbericht (Stundenzettel) */
export interface MonthReport {
  /** `YYYY-MM` */
  month: string;
  from: IsoDate;
  to: IsoDate;
  displayName: string;
  /** Stichtag (heute): spätere Tage zählen noch nicht zum Saldo */
  asOf: IsoDate;
  days: MonthReportDay[];
  totals: SummaryResponse['totals'] & { breakMinutes: number };
  /** Saldo inkl. Anfangssaldo vor dem ersten Tag des Monats */
  balanceBeforeMinutes: number;
  /** Saldo inkl. Anfangssaldo am Monatsende (nur Tage bis heute) */
  balanceAfterMinutes: number;
}

/** Tag im Home Office (für die Homeoffice-Pauschale) */
export interface HomeOfficeDay {
  date: IsoDate;
  netMinutes: number;
}

/** Jahresliste der Home-Office-Tage: Arbeitstage mit Arbeitszeit und Ort Home Office */
export interface HomeOfficeYear {
  year: number;
  homeDays: number;
  officeDays: number;
  days: HomeOfficeDay[];
}

// ---------- Datensicherung (JSON-Export/-Import je Benutzer) ----------

export const EXPORT_FORMAT = 'time-tracker-export';
/**
 * 2 = mit Urlaubskonto, 3 = mit Resturlaub zum Start und Urlaubsverfall, 4 = mit halben Tagen
 * (ältere Dateien werden weiterhin gelesen)
 */
export const EXPORT_FORMAT_VERSION = 4;

/** Arbeitspaket im Export; `id` gilt nur innerhalb der Datei (Bezug für Buchungen). */
export interface ExportWorkPackage {
  id: number;
  code: string | null;
  name: string;
  active: boolean;
  budgetQuarters: number | null;
}

export interface ExportProject {
  code: string | null;
  name: string;
  active: boolean;
  packages: ExportWorkPackage[];
}

export interface ExportDay {
  date: IsoDate;
  /** `null` = automatisch */
  dayType: DayType | null;
  /** Ab Format 4; fehlt in älteren Dateien (= ganzer Tag) */
  halfDay: boolean;
  location: Location | null;
  note: string | null;
}

export interface ExportStamp {
  date: IsoDate;
  start: ClockTime;
  end: ClockTime | null;
}

export interface ExportBooking {
  date: IsoDate;
  /** Verweist auf {@link ExportWorkPackage.id} */
  workPackageId: number;
  quarters: number;
  comment: string | null;
}

/** Alle Daten eines Benutzers (Datensicherung außerhalb von HA-Backups). */
export interface UserExport {
  format: typeof EXPORT_FORMAT;
  formatVersion: number;
  /** Schema-Version der Datenbank beim Export (nur zur Information) */
  schemaVersion: number;
  appVersion: string;
  exportedAt: string;
  settings: UserSettings;
  schedules: ScheduleInput[];
  days: ExportDay[];
  stamps: ExportStamp[];
  projects: ExportProject[];
  bookings: ExportBooking[];
  /** Ab Format 2; fehlt in älteren Dateien (= keine) */
  vacationEntitlements: VacationEntitlementInput[];
  /** Ab Format 2; fehlt in älteren Dateien (= keine) */
  vacationCarryovers: VacationCarryover[];
}

export interface ImportResult {
  user: User;
  counts: {
    schedules: number;
    days: number;
    stamps: number;
    projects: number;
    packages: number;
    bookings: number;
    vacationEntitlements: number;
    vacationCarryovers: number;
  };
}
