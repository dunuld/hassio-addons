/**
 * Gemeinsame DTOs für Server (server/src) und Angular-Frontend (src/app).
 * Nur Typen – diese Datei darf keinen Laufzeitcode enthalten.
 * Alle Beträge sind vorzeichenbehaftete Integer-Cent (Ausgaben negativ).
 * Datumswerte sind ISO-Strings `yyyy-mm-dd`, Zeitstempel ISO-8601.
 */

export type CategoryKind = 'expense' | 'income' | 'transfer';

export interface Category {
  id: number;
  name: string;
  /** Hex-Farbe, z. B. `#4caf50` */
  color: string;
  kind: CategoryKind;
  sort: number;
  /**
   * Fallback-Kategorie für Buchungen ohne passende Regel; genau eine je Typ `expense`
   * („Sonstiges“, Abbuchungen) und `income` („Sonstige Einnahmen“, Gutschriften).
   * Nicht löschbar, Typ nicht änderbar.
   */
  isDefault: boolean;
}

export interface CategoryInput {
  name: string;
  color: string;
  kind: CategoryKind;
  sort?: number;
}

/** `any` = Empfänger oder Verwendungszweck */
export type RuleField = 'counterparty' | 'purpose' | 'any';
export type RuleMatchType = 'contains' | 'regex';

export interface Rule {
  id: number;
  categoryId: number;
  field: RuleField;
  matchType: RuleMatchType;
  /** Vergleich immer ohne Beachtung der Groß-/Kleinschreibung */
  pattern: string;
  /** Kleinere Zahl = wird zuerst geprüft; erste passende Regel gewinnt */
  priority: number;
}

export interface RuleInput {
  categoryId: number;
  field: RuleField;
  matchType: RuleMatchType;
  pattern: string;
  priority?: number;
}

export interface Account {
  id: number;
  iban: string;
  bank: string;
  /** Anzeigename, z. B. „Girokonto“; Standard: `<Bank> ••<letzte 4 Stellen der IBAN>` */
  name: string;
  /** Hex-Farbe, z. B. `#2196f3` */
  color: string;
  sort: number;
  /** false = nur sichtbar, wenn das Konto ausdrücklich ausgewählt ist (nicht unter „Alle Konten“) */
  includeInReports: boolean;
  statementCount: number;
  /** Neuer Saldo des jüngsten Auszugs; `null` ohne Auszüge */
  balanceCents: number | null;
  /** Monat des jüngsten Auszugs (`YYYY-MM`); `null` ohne Auszüge */
  balanceMonth: string | null;
}

export interface AccountInput {
  name?: string;
  color?: string;
  sort?: number;
  includeInReports?: boolean;
}

export interface Statement {
  id: number;
  accountId: number;
  /** Anzeigename des Kontos */
  accountName: string;
  bank: string;
  iban: string;
  year: number;
  month: number;
  openingCents: number;
  closingCents: number;
  fileName: string;
  importedAt: string;
  transactionCount: number;
}

/** `transfer` = automatisch als Umbuchung zwischen eigenen Konten erkannt */
export type CategorySource = 'rule' | 'manual' | 'default' | 'transfer';

export interface Transaction {
  id: number;
  statementId: number;
  accountId: number;
  bookingDate: string;
  valueDate: string;
  type: string;
  counterparty: string;
  purpose: string;
  amountCents: number;
  categoryId: number | null;
  categorySource: CategorySource;
  ruleId: number | null;
}

export interface TransactionQuery {
  /** Ohne Angabe: alle Konten mit `includeInReports` */
  accountId?: number;
  /** Ohne `month`: das ganze Jahr */
  year?: number;
  /** Nur zusammen mit `year` */
  month?: number;
  categoryId?: number;
  q?: string;
}

export interface TransactionPatch {
  categoryId: number;
  /** Legt zusätzlich eine Regel für den Empfänger dieser Buchung an */
  createRule?: boolean;
}

export interface TransactionPatchResult {
  transaction: Transaction;
  rule?: Rule;
}

export interface ImportResult {
  statement: Statement;
  /** Zeitraum des Auszugs (ISO-Datum) */
  periodFrom: string;
  periodTo: string;
  transactionCount: number;
  /** true, wenn das Konto bei diesem Import neu angelegt wurde */
  accountCreated: boolean;
  uncategorizedCount: number;
  /** Buchungen, die durch diesen Import als Umbuchung zwischen eigenen Konten erkannt wurden
   *  (inkl. Gegenbuchungen auf anderen Konten) */
  transferCount: number;
  /** Buchungen, die eine vorgemerkte manuelle Zuordnung aus einer Datensicherung erhalten haben */
  restoredCount: number;
  /** Summe aller Buchungen */
  sumCents: number;
  /** true, wenn Summe der Buchungen = Neuer Saldo − Alter Saldo */
  balanceOk: boolean;
  warnings: string[];
}

/** Kennung des Sicherungsformats (`Backup.format`) */
export type BackupFormat = 'haushaltsbuch-datensicherung';

/** Kategorie in einer Datensicherung; Regeln und Zuordnungen verweisen über den Namen darauf. */
export interface BackupCategory {
  name: string;
  color: string;
  kind: CategoryKind;
  sort: number;
  /** Fallback-Kategorie; wird beim Import auf die vorhandene Fallback-Kategorie desselben Typs abgebildet */
  isDefault: boolean;
}

export interface BackupRule {
  /** Name der Kategorie */
  category: string;
  field: RuleField;
  matchType: RuleMatchType;
  pattern: string;
  priority: number;
}

export interface BackupAccount {
  iban: string;
  bank: string;
  name: string;
  color: string;
  sort: number;
  includeInReports: boolean;
}

/**
 * Manuelle Zuordnung einer Buchung über einen stabilen Schlüssel, der einen Neuimport der
 * Auszüge überlebt: IBAN + Buchungsdatum + Betrag + Empfänger + Hash des Verwendungszwecks.
 * `occurrence` unterscheidet sonst gleiche Buchungen (0 = erste, nach Reihenfolge im Auszug).
 */
export interface BackupAssignment {
  iban: string;
  bookingDate: string;
  amountCents: number;
  counterparty: string;
  /** SHA-256 (hex, 16 Zeichen) des normalisierten Verwendungszwecks */
  purposeHash: string;
  occurrence: number;
  /** Name der Kategorie */
  category: string;
}

/** Datensicherung (Export/Import unter Einstellungen → Datensicherung) */
export interface Backup {
  format: BackupFormat;
  version: 1;
  /** Zeitstempel ISO-8601 */
  exportedAt: string;
  /** Version des Add-ons beim Export */
  appVersion: string;
  categories: BackupCategory[];
  rules: BackupRule[];
  accounts: BackupAccount[];
  /** Manuelle Zuordnungen inkl. noch vorgemerkter (nicht zuordenbarer) Zuordnungen */
  assignments: BackupAssignment[];
}

/**
 * `merge` = Kategorien nach Namen abgleichen/ergänzen, fehlende Regeln hinzufügen;
 * `replace` = alle Regeln und nicht enthaltene Kategorien löschen, dann wie `merge`.
 */
export type BackupImportMode = 'merge' | 'replace';

export interface BackupImportRequest {
  mode: BackupImportMode;
  backup: Backup;
}

export interface BackupImportResult {
  categoriesCreated: number;
  categoriesUpdated: number;
  categoriesDeleted: number;
  rulesCreated: number;
  rulesDeleted: number;
  accountsCreated: number;
  accountsUpdated: number;
  /** Zuordnungen, die vorhandenen Buchungen direkt zugewiesen wurden */
  assignmentsApplied: number;
  /** Zuordnungen ohne passende Buchung; werden beim nächsten passenden PDF-Import angewendet */
  assignmentsPending: number;
  /** Zuordnungen, deren Kategorie nicht existiert */
  assignmentsSkipped: number;
  /** Buchungen, die anschließend durch „Regeln neu anwenden“ geändert wurden */
  reapplied: number;
  warnings: string[];
}

export interface BackupStatus {
  /** Vorgemerkte Zuordnungen, die auf den Import des passenden Auszugs warten */
  pendingAssignments: number;
}

export interface ReapplyResult {
  updated: number;
}

export interface CategoryTotal {
  categoryId: number;
  name: string;
  color: string;
  kind: CategoryKind;
  totalCents: number;
  count: number;
}

export interface AccountBalance {
  accountId: number;
  name: string;
  color: string;
  /** Neuer Saldo des jüngsten Auszugs bis einschließlich zum Berichtsmonat */
  balanceCents: number;
  /** Monat dieses Auszugs (`YYYY-MM`); älter als der Berichtsmonat, wenn dessen Auszug fehlt */
  asOf: string;
}

export interface MonthlyReport {
  year: number;
  month: number;
  incomeCents: number;
  /** negativ */
  expenseCents: number;
  balanceCents: number;
  categories: CategoryTotal[];
  /** Kontostände zum Monatsende (gleiche Kontoauswahl wie der Bericht); Konten ohne Auszug fehlen */
  accountBalances: AccountBalance[];
  /** Summe der Kontostände; `null`, wenn kein Konto einen Auszug bis zu diesem Monat hat */
  totalBalanceCents: number | null;
}

export interface TrendMonth {
  /** `YYYY-MM` */
  month: string;
  totals: { categoryId: number; totalCents: number }[];
}

export interface TrendReport {
  from: string;
  to: string;
  categories: Pick<Category, 'id' | 'name' | 'color' | 'kind'>[];
  months: TrendMonth[];
}

/** Einnahmen, Ausgaben und Saldo eines Monats bzw. Jahres (wie in {@link MonthlyReport}) */
export interface PeriodTotals {
  incomeCents: number;
  /** negativ */
  expenseCents: number;
  balanceCents: number;
}

export interface YearlyMonth extends PeriodTotals {
  /** 1–12 */
  month: number;
}

export interface YearlyCategory {
  categoryId: number;
  name: string;
  color: string;
  kind: Exclude<CategoryKind, 'transfer'>;
  /** Summe je Monat (Index 0 = Januar) */
  months: number[];
  totalCents: number;
  /** Summe ÷ {@link YearlyReport.monthCount}, auf Cent gerundet; 0 ohne Monate mit Buchungen */
  averageCents: number;
  /** Summe im Vorjahr */
  previousTotalCents: number;
}

/** Jahresübersicht; Umbuchungen zählen wie in der Monatsübersicht nicht mit. */
export interface YearlyReport extends PeriodTotals {
  year: number;
  /** Immer 12 Einträge (Januar–Dezember) */
  months: YearlyMonth[];
  /** Monate des Jahres mit mindestens einer Buchung (Basis des Monatsdurchschnitts) */
  monthCount: number;
  /** Alle Kategorien außer Umbuchungen, sortiert wie in der Monatsübersicht */
  categories: YearlyCategory[];
  /** Summen des Vorjahres zum Vergleich */
  previous: PeriodTotals;
}

/**
 * Monat, mit dem Übersicht und Transaktionen öffnen (und auf dem der Standardzeitraum des Verlaufs
 * endet): `current` = aktueller Monat, `previous` = letzter abgeschlossener Monat.
 */
export type InitialMonth = 'current' | 'previous';

/** App-weite Einstellungen (serverseitig gespeichert, gelten für alle Geräte) */
export interface AppSettings {
  /** Standard: `current` */
  initialMonth: InitialMonth;
}

/** `PUT api/settings`: nur die übergebenen Einstellungen werden geändert. */
export type AppSettingsInput = Partial<AppSettings>;

export interface HealthResponse {
  status: 'ok';
  version: string;
}

export interface ApiError {
  error: string;
  /** Maschinenlesbarer Code, z. B. `DUPLICATE_STATEMENT` */
  code?: string;
  /** Bei Duplikat: der bereits vorhandene Auszug */
  existing?: Statement;
}
