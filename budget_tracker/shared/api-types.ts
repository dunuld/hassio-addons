/**
 * Gemeinsame DTOs für Server (server/src) und Angular-Frontend (src/app).
 * Nur Typen – diese Datei darf keinen Laufzeitcode enthalten.
 * Alle Beträge sind vorzeichenbehaftete Integer-Cent (Ausgaben negativ).
 * Datumswerte sind ISO-Strings `yyyy-mm-dd`, Zeitstempel ISO-8601.
 */

/**
 * `savings` = Sparen & Anlegen (Sparpläne, Überweisungen aufs Depot): kein Konsum, sondern
 * Vermögensaufbau – zählt getrennt von den Ausgaben (seit 1.8.0).
 */
export type CategoryKind = 'expense' | 'income' | 'transfer' | 'savings';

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
  /**
   * Monatsbudget in Cent (positiv, seit 1.9.0); `null` = kein Budget. Nur Kategorien vom Typ
   * `expense` können ein Budget haben – beim Wechsel auf einen anderen Typ entfällt es.
   */
  budgetCents: number | null;
}

export interface CategoryInput {
  name: string;
  color: string;
  kind: CategoryKind;
  sort?: number;
  /** Monatsbudget in Cent (Ganzzahl > 0, nur Typ `expense`); `null` entfernt das Budget */
  budgetCents?: number | null;
}

/** `any` = Empfänger oder Verwendungszweck */
export type RuleField = 'counterparty' | 'purpose' | 'any';
export type RuleMatchType = 'contains' | 'regex';
/** `in` = nur Gutschriften (Betrag > 0), `out` = nur Abbuchungen (Betrag < 0), `any` = beide */
export type RuleDirection = 'any' | 'in' | 'out';

/**
 * Bedingungen einer Regel zusätzlich zum Textmuster. Der Betragsbereich bezieht sich auf den
 * Betrag **ohne Vorzeichen** (Integer-Cent, Grenzen einschließlich); ob Gutschrift oder Abbuchung,
 * legt `direction` fest. `null` = keine Grenze.
 */
export interface RuleConditions {
  direction: RuleDirection;
  minCents: number | null;
  maxCents: number | null;
}

export interface Rule extends RuleConditions {
  id: number;
  categoryId: number;
  field: RuleField;
  matchType: RuleMatchType;
  /** Vergleich immer ohne Beachtung der Groß-/Kleinschreibung */
  pattern: string;
  /** Kleinere Zahl = wird zuerst geprüft; erste passende Regel gewinnt */
  priority: number;
}

export interface RuleInput extends Partial<RuleConditions> {
  categoryId: number;
  field: RuleField;
  matchType: RuleMatchType;
  pattern: string;
  priority?: number;
}

/**
 * `POST api/rules/preview`: Regel probeweise auf alle importierten Buchungen anwenden.
 * Mit `ruleId` wird die bestehende Regel durch den Entwurf ersetzt gedacht (Bearbeiten).
 */
export interface RulePreviewRequest extends RuleInput {
  ruleId?: number;
}

export interface RulePreview {
  /** Buchungen, auf die Muster und Bedingungen passen (unabhängig von anderen Regeln) */
  matchCount: number;
  /** davon mit einer anderen Kategorie als der Zielkategorie */
  otherCategoryCount: number;
  /** davon manuell zugeordnet oder als Umbuchung erkannt – ändern sich durch Regeln nie */
  fixedCount: number;
  /** davon von einer Regel mit höherer Priorität abgefangen – hier greift die Regel nicht */
  shadowedCount: number;
  /** Regeln mit höherer Priorität, die Treffer abfangen (IDs, nach Priorität) */
  shadowedBy: number[];
  /** Regel mit höherer Priorität, die diese Regel immer verdeckt (unabhängig von den Buchungen) */
  coveredBy: number | null;
  /** Treffer, neueste zuerst; höchstens 100 (Anzahl aller Treffer: `matchCount`) */
  transactions: Transaction[];
}

/** `GET api/rules/analysis`: Wirkung jeder Regel auf die vorhandenen Buchungen. */
export interface RuleStats {
  ruleId: number;
  /** Buchungen, auf die Muster und Bedingungen passen */
  matchCount: number;
  /** davon Buchungen, bei denen die Regel als erste passende Regel greift */
  effectiveCount: number;
  /** Regeln mit höherer Priorität, die Treffer dieser Regel abfangen (IDs, nach Priorität) */
  shadowedBy: number[];
  /** Regel mit höherer Priorität, die diese Regel immer verdeckt – sie kann nie greifen */
  coveredBy: number | null;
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
  /** Legt zusätzlich eine Regel an (ohne `rule`: Empfänger dieser Buchung, „enthält“) */
  createRule?: boolean;
  /**
   * Einstellungen der neuen Regel, z. B. Muster aus dem Verwendungszweck (`field: 'purpose'`)
   * oder Bedingungen. Ohne `pattern` wird der Text des Feldes der Buchung verwendet.
   */
  rule?: Partial<Omit<RuleInput, 'categoryId'>>;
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
  /**
   * Monatsbudget in Cent (seit 1.9.0); `null` = kein Budget. Fehlt das Feld (ältere
   * Sicherungen), bleibt das Budget einer vorhandenen Kategorie unverändert.
   */
  budgetCents?: number | null;
}

export interface BackupRule extends Partial<RuleConditions> {
  /** Name der Kategorie */
  category: string;
  field: RuleField;
  matchType: RuleMatchType;
  pattern: string;
  priority: number;
  // Bedingungen (seit 1.6.0) sind optional: ältere Sicherungen ohne diese Felder gelten für
  // beide Richtungen und jeden Betrag.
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
  /** Monatsbudget der Kategorie in Cent; `null` = kein Budget (immer `null` außer bei Ausgaben) */
  budgetCents: number | null;
}

/** Summe über alle Ausgabenkategorien mit Budget („Budget gesamt vs. ausgegeben“). */
export interface BudgetSummary {
  /** Summe der Monatsbudgets in Cent (positiv) */
  budgetCents: number;
  /**
   * Ausgegeben in diesen Kategorien in Cent (positiv; Erstattungen mindern es, eine Kategorie mit
   * mehr Erstattungen als Ausgaben zählt mit 0)
   */
  spentCents: number;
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

export interface MonthlyReport extends PeriodTotals {
  year: number;
  month: number;
  categories: CategoryTotal[];
  /** Kontostände zum Monatsende (gleiche Kontoauswahl wie der Bericht); Konten ohne Auszug fehlen */
  accountBalances: AccountBalance[];
  /** Summe der Kontostände; `null`, wenn kein Konto einen Auszug bis zu diesem Monat hat */
  totalBalanceCents: number | null;
  /** Budget gesamt vs. ausgegeben; `null`, wenn keine Kategorie ein Budget hat */
  budget: BudgetSummary | null;
}

export interface TrendMonth {
  /** `YYYY-MM` */
  month: string;
  totals: { categoryId: number; totalCents: number }[];
}

export interface TrendReport {
  from: string;
  to: string;
  /** `budgetCents` = aktuelles Monatsbudget; gilt für jeden Monat des Zeitraums gleich */
  categories: Pick<Category, 'id' | 'name' | 'color' | 'kind' | 'budgetCents'>[];
  months: TrendMonth[];
}

/**
 * Einnahmen, Ausgaben, Sparen und Saldo eines Monats bzw. Jahres. Umbuchungen zählen nicht.
 * Saldo = Einnahmen − Ausgaben − Sparen = frei verfügbarer Rest.
 */
export interface PeriodTotals {
  incomeCents: number;
  /** negativ */
  expenseCents: number;
  /** Summe der Kategorien vom Typ `savings`; negativ = gespart (Entnahmen mindern sie) */
  savingsCents: number;
  balanceCents: number;
  /**
   * Sparquote in Prozent der Einnahmen (gespart ÷ Einnahmen × 100, auf eine Nachkommastelle
   * gerundet); `null` ohne Einnahmen
   */
  savingsRate: number | null;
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
  /**
   * Konto, mit dem die Kontoauswahl (Übersicht, Transaktionen, Verlauf, Jahr) beim Laden der App
   * vorbelegt wird; `null` = kein Standard („Alle Konten“ bzw. die im Browser gemerkte Auswahl).
   * Zeigt der gespeicherte Wert auf ein gelöschtes Konto, liefert der Server `null`.
   */
  defaultAccountId: number | null;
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
