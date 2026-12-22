/** Gemeinsame DTOs von Frontend (src/) und Backend (server/). Geldbeträge sind Cent (Ganzzahl). */

export interface HealthResponse {
  status: 'ok';
  version: string;
}

export interface ApiError {
  error: string;
  /** Maschinenlesbarer Code, z. B. `NOT_FOUND` */
  code?: string;
}

/** Art eines importierten ING-Dokuments. */
export type DocumentType =
  | 'buy'
  | 'sell'
  | 'dividend'
  | 'statement'
  /** Steuerrelevanter Umtausch, z. B. Fondsverschmelzung */
  | 'exchange'
  /** Vorabpauschale thesaurierender Fonds */
  | 'advance_lump_sum';

/**
 * Art einer Buchung. `opening` ist ein manuell erfasster Startbestand
 * (Stücke samt Einstandswert, die vor dem ältesten importierten Kauf erworben wurden).
 */
export type TransactionType =
  | 'buy'
  | 'sell'
  | 'dividend'
  | 'opening'
  /** Umtausch: Abgang des alten Wertpapiers (wie ein Verkauf, ohne Geldfluss) */
  | 'exchange_out'
  /** Umtausch: Zugang des neuen Wertpapiers (wie ein Kauf, ohne Geldfluss) */
  | 'exchange_in'
  /** Vorabpauschale: steuerpflichtiger Ertrag ohne Auszahlung */
  | 'advance_lump_sum';

/** Ein Depot, erkannt an der Depotnummer der importierten Dokumente. */
export interface Depot {
  id: number;
  /** Depotnummer; leer bei Dokumenten ohne erkennbare Nummer */
  number: string;
  /** Eigene Bezeichnung, z. B. „Gemeinschaftsdepot“ */
  label: string | null;
  /** Anzeigename: Bezeichnung, sonst Depotnummer */
  displayName: string;
  /** Depotauszug, ab dessen Stichtag gerechnet wird; `null` = gesamte Historie */
  startDocumentId: number | null;
  startDate: string | null;
  documentCount: number;
  /**
   * Standarddepot: Die Depotauswahl ist beim Laden der App damit vorbelegt (gilt für alle Geräte).
   * Höchstens ein Depot ist Standard; keins = „Alle Depots“ bzw. die im Browser gemerkte Auswahl.
   */
  isDefault: boolean;
  /** Depotauszüge des Depots (neueste zuerst) – mögliche Startpunkte */
  statements: { id: number; date: string }[];
}

export interface DepotUpdate {
  label?: string | null;
  startDocumentId?: number | null;
  /** `true` macht das Depot zum Standarddepot (ein bisheriges verliert den Status), `false` hebt ihn auf */
  isDefault?: boolean;
}

export interface DepotDocument {
  id: number;
  depotId: number;
  depotName: string;
  type: DocumentType;
  fileName: string;
  /** ISO-Datum des Dokuments (Ausführungstag, Zahltag bzw. Stichtag) */
  date: string;
  /** Ordernummer o. Ä., falls vorhanden */
  reference: string | null;
  source: 'upload' | 'inbox';
  importedAt: string;
  /** Kurzbeschreibung, z. B. „Kauf 3 × iShares Core MSCI World“ */
  summary: string;
}

export interface Transaction {
  id: number;
  documentId: number | null;
  depotId: number;
  type: TransactionType;
  /** ISO-Datum */
  date: string;
  isin: string;
  name: string;
  /** Stückzahl (bei Dividenden: Bestand, auf den gezahlt wurde; 0 wenn unbekannt) */
  quantity: number;
  /** Kurs in EUR je Stück (0 wenn nicht zutreffend) */
  price: number;
  /** Kurswert bzw. Bruttoertrag */
  grossCents: number;
  /** Provision und Entgelte */
  feeCents: number;
  /** Einbehaltene Steuern (negativ = Erstattung) */
  taxCents: number;
  /** Kauf: Endbetrag zu Lasten; Verkauf/Dividende: Gutschrift; Startbestand: Einstandswert */
  totalCents: number;
  /** Verkauf: Veräußerungsgewinn bzw. -verlust laut Bank (`null`, wenn nicht ausgewiesen) */
  gainCents: number | null;
}

/** Manuell erfasster Startbestand. */
export interface OpeningInput {
  /** Depotnummer; ein noch unbekanntes Depot wird angelegt */
  depotNumber: string;
  isin: string;
  name: string;
  /** ISO-Datum des (ursprünglichen) Kaufs */
  date: string;
  quantity: number;
  /** Gesamter Einstandswert in Cent */
  costCents: number;
}

export type ImportStatus = 'imported' | 'duplicate' | 'failed';

export interface ImportResult {
  fileName: string;
  status: ImportStatus;
  /** Verständliche Meldung (deutsch) */
  message: string;
  document?: DepotDocument;
}

/** PDF aus dem Eingangsordner, die nicht importiert werden konnte. */
export interface ImportFailure {
  id: number;
  fileName: string;
  reason: string;
  createdAt: string;
}

/** Herkunft eines Kurses; `yahoo` = Online-Kurs von Yahoo Finance */
export type PriceSource = 'document' | 'manual' | 'ha' | 'yahoo';

/** Abruf der Online-Kurse: aus, einmal täglich nach Börsenschluss oder laufend */
export type PriceUpdateMode = 'off' | 'daily' | 'intraday';

export interface PriceUpdateStatus {
  mode: PriceUpdateMode;
  /** Abstand der Abrufe im Modus `intraday` (Minuten) */
  intervalMinutes: number;
  running: boolean;
  /** Ende des letzten Abrufs (ISO-Zeitstempel) */
  lastRunAt: string | null;
  /** Anzahl der beim letzten Abruf gespeicherten Kurse */
  lastUpdated: number;
  /** Probleme beim letzten Abruf, z. B. kein Kürzel gefunden */
  lastErrors: string[];
}

/**
 * Herkunft des Einstandswerts einer Position: Abrechnungen (bzw. erfasster Startbestand),
 * Kurswert des Depotauszugs, der als Startpunkt dient, oder manuell eingetragener Einstandskurs
 * für die Stücke aus dem Startpunkt.
 */
export type CostSource = 'transactions' | 'start' | 'manual';

/** Vergleich des Online-Kurses mit dem Kurs eines Depotauszugs am selben Stichtag. */
export interface PriceCheck {
  /** Stichtag des Depotauszugs */
  date: string;
  /** Kurs laut Depotauszug (EUR) */
  documentPrice: number;
  /** Online-Kurs desselben Tages (EUR) */
  onlinePrice: number;
  /** Abweichung des Online-Kurses in Prozent (z. B. `-12.5`) */
  deviationPct: number;
}

export interface Position {
  isin: string;
  name: string;
  quantity: number;
  /** Einstandswert des aktuellen Bestands (FIFO, inkl. Kaufgebühren) */
  costCents: number;
  /**
   * Herkunft des Einstandswerts: `start`, solange noch Stücke aus dem Startpunkt mit dessen
   * Kurswert im Bestand sind; `manual`, wenn deren Einstandskurs eingetragen ist.
   */
  costSource: CostSource;
  /** Eingetragener Einstandskurs (EUR je Stück) der Stücke aus dem Startpunkt, sonst `null` */
  costPrice: number | null;
  /**
   * Depot, dessen Startpunkt dieses Wertpapier enthält – dort lässt sich der Einstandskurs
   * eintragen. `null`, wenn kein bzw. mehr als ein Depot infrage kommt.
   */
  startDepotId: number | null;
  /** Letzter bekannter Kurs in EUR; `null`, wenn kein Kurs bekannt ist */
  price: number | null;
  priceDate: string | null;
  priceSource: PriceSource | null;
  /** Alter des Kurses in Börsentagen bis zum Bewertungsstichtag (`asOf`); `null` ohne Kurs */
  priceAgeDays: number | null;
  /** Der Kurs ist älter als 3 Börsentage – vermutlich veraltet (kein bzw. ein schlechtes Kürzel) */
  priceStale: boolean;
  /**
   * Starke Abweichung des Online-Kurses vom Kurs des letzten Depotauszugs am selben Stichtag –
   * das Yahoo-Kürzel sollte geprüft werden. `null` = unauffällig bzw. nicht prüfbar.
   */
  priceCheck: PriceCheck | null;
  /** HA-Entität, aus der der Kurs gelesen wird */
  priceEntity: string | null;
  /** Online-Kurse für dieses Wertpapier abrufen */
  onlinePrices: boolean;
  /** Selbst eingetragenes Yahoo-Kürzel, z. B. `VGWL.DE` */
  priceSymbol: string | null;
  /** Automatisch ermitteltes Yahoo-Kürzel */
  resolvedSymbol: string | null;
  valueCents: number;
  /** Kursgewinn seit Kauf (Wert − Einstandswert) */
  gainCents: number;
  gainPct: number | null;
  /** Kursgewinn seit Periodenbeginn (01.01. bzw. Startpunkt) */
  ytdGainCents: number;
  ytdGainPct: number | null;
  /** Bezugsgröße des Kursgewinns seit Jahresbeginn: Wert zu Periodenbeginn plus Käufe */
  ytdBaseCents: number;
  /** Im gewählten Jahr realisierter Gewinn (vor Steuern) */
  realizedCents: number;
  /** Im gewählten Jahr ausgezahlte Dividenden (netto) */
  dividendsNetCents: number;
}

export interface MonthlyFigures {
  /** 1–12 */
  month: number;
  investedCents: number;
  dividendsNetCents: number;
  realizedCents: number;
}

/** Interner Zinsfuß eines Zeitraums, nach Steuern und Gebühren. */
export interface IrrFigure {
  /** Rendite in %; `null` = nicht berechenbar, siehe `reason` */
  pct: number | null;
  /** `true` = pro Jahr; `false` = Zeitraum unter einem Jahr, nicht hochgerechnet */
  annualized: boolean;
  /** Erste und letzte Zahlung des Zeitraums (letzte: in der Regel der Depotwert) */
  from: string | null;
  to: string | null;
  /** Grund, warum kein Wert vorliegt */
  reason: string | null;
}

export interface Irr {
  /** Seit der ersten Buchung bzw. dem Startpunkt bis zum Bewertungsstichtag */
  total: IrrFigure;
  /** Im gewählten Jahr */
  year: IrrFigure;
}

export interface Overview {
  year: number;
  /** Gewähltes Depot; `null` = alle Depots zusammen */
  depotId: number | null;
  /**
   * Beginn des Auswertungszeitraums: 01.01. des Jahres oder – wenn ein Depotauszug als Startpunkt
   * in diesem Jahr liegt – dessen Stichtag. Gilt für Investitionen, Gewinne, Dividenden und den
   * Kursgewinn „seit Jahresbeginn“.
   */
  periodStart: string;
  /**
   * Stichtag des als Startpunkt gewählten Depotauszugs (bei allen Depots: der früheste);
   * Einstandswerte der Bestände von dort sind Kurswerte des Auszugs. `null` = gesamte Historie.
   */
  startDate: string | null;
  /** Jahre, für die Daten vorliegen (absteigend), immer inkl. des aktuellen Jahres */
  years: number[];
  /** Bewertungsstichtag: heute bzw. 31.12. bei vergangenen Jahren */
  asOf: string;
  /** Summe aller Käufe im Jahr inkl. Gebühren */
  investedGrossCents: number;
  /** Käufe abzüglich Verkaufserlöse */
  investedNetCents: number;
  feesCents: number;
  /** Realisierte Gewinne im Jahr (FIFO, nach Gebühren, vor Steuern) */
  realizedCents: number;
  dividendsGrossCents: number;
  dividendsNetCents: number;
  /** Einbehaltene Steuern auf Verkäufe, Erträge und Vorabpauschalen */
  taxesCents: number;
  /** Vorabpauschalen des Jahres (steuerpflichtig, ohne Auszahlung) */
  advanceLumpSumCents: number;
  /** Depotwert zum Stichtag */
  valueCents: number;
  costCents: number;
  /** Kursgewinn seit Kauf über alle Positionen */
  gainCents: number;
  gainPct: number | null;
  /** Kursgewinn seit Periodenbeginn (01.01. bzw. Startpunkt) */
  ytdGainCents: number;
  ytdGainPct: number | null;
  irr: Irr;
  /** Freistellungsauftrag in Cent (0 = nicht konfiguriert) */
  exemptionCents: number;
  /** Davon rechnerisch verbraucht (Bruttoerträge + realisierte Gewinne + Vorabpauschalen, min. 0) */
  exemptionUsedCents: number;
  positions: Position[];
  monthly: MonthlyFigures[];
  /** Hinweise auf Datenlücken, z. B. fehlender Startbestand */
  warnings: string[];
}

/** Depotwert an einem Tag (Verlaufs-Chart der Übersicht). */
export interface ValuePoint {
  /** ISO-Datum */
  date: string;
  /** Bestand des Tages × letzter bekannter Schlusskurs (ohne Kurs: Einstandswert) */
  valueCents: number;
  /** Investiertes Kapital: Einstandswert des Bestands an diesem Tag (FIFO) */
  costCents: number;
}

/** Zeitraum des Verlaufs: ein Jahr oder die gesamte Historie */
export type ValueHistoryRange = 'year' | 'all';

/** Verlauf des Depotwerts – je Depot bzw. für alle Depots zusammen. */
export interface ValueHistory {
  /** Gewähltes Depot; `null` = alle Depots zusammen */
  depotId: number | null;
  range: ValueHistoryRange;
  /** Jahr bei `range = year`, sonst `null` */
  year: number | null;
  /**
   * Abstand der Punkte: Börsentage (Montag–Freitag) bzw. bei mehr als 400 Tagen wöchentlich.
   * Der letzte Punkt ist immer der Stichtag (heute bzw. 31.12.).
   */
  interval: 'day' | 'week';
  /** Leer, solange im Zeitraum nichts im Bestand war */
  points: ValuePoint[];
}

export interface SecurityUpdate {
  /** HA-Entität mit dem aktuellen Kurs in EUR; leer/`null` = keine */
  priceEntity?: string | null;
  /** Online-Kurse abrufen (Standard: ja) */
  onlinePrices?: boolean;
  /** Yahoo-Kürzel festlegen; leer/`null` = automatisch ermitteln */
  priceSymbol?: string | null;
}

/** Einstandskurs der Stücke aus dem Startpunkt eines Depots. */
export interface CostPriceInput {
  /** EUR je Stück, z. B. aus der ING-App; `null` = wieder den Kurswert des Depotauszugs verwenden */
  price: number | null;
}

/**
 * Zeitraum beim Öffnen von Übersicht und Dividenden: das Jahr des aktuellen oder des letzten
 * (abgeschlossenen) Monats – bei `previous` im Januar also das Vorjahr.
 */
export type InitialMonth = 'current' | 'previous';

/** Einstellungen der App, gespeichert in der Datenbank. */
export interface Settings {
  initialMonth: InitialMonth;
}

export type SettingsUpdate = Partial<Settings>;

export interface PriceInput {
  /** Kurs in EUR je Stück */
  price: number;
  /** ISO-Datum; Standard: heute */
  date?: string;
}

/** Status einer Dividende im Kalender */
export type DividendStatus =
  /** gezahlt laut Ertragsgutschrift */
  | 'paid'
  /** Ex-Tag liegt zurück, Gutschrift steht noch aus */
  | 'pending'
  /** hochgerechnet aus den Zahlungen der letzten 12 Monate */
  | 'expected';

/** Bedeutung des Datums einer Dividende im Kalender */
export type DividendDateKind =
  /** Zahltag laut Ertragsgutschrift */
  | 'payment'
  /** voraussichtlicher Zahltag: Ex-Tag plus Abstand aus den eigenen Gutschriften */
  | 'estimated_payment'
  /** (voraussichtlicher) Ex-Tag – ohne eigene Gutschrift ist der Zahltag unbekannt */
  | 'ex';

export interface DividendEntry {
  /** Zahltag bzw. voraussichtlicher Zahltag; ohne eigene Gutschrift der Ex-Tag (siehe `dateKind`) */
  date: string;
  dateKind: DividendDateKind;
  /** (Voraussichtlicher) Ex-Tag; bei gezahlten nur, wenn er in der Gutschrift steht */
  exDate: string | null;
  isin: string;
  name: string;
  status: DividendStatus;
  /** Stückzahl (gezahlt: laut Abrechnung, sonst aktueller Bestand) */
  quantity: number;
  /** Betrag je Stück in EUR (nur ausstehend/erwartet) */
  perShare: number | null;
  /** Bruttobetrag (erwartet: Schätzung vor Steuern) */
  grossCents: number;
  /** Nettobetrag – nur bei gezahlten Dividenden bekannt */
  netCents: number | null;
}

export interface DividendMonth {
  /** 1–12 */
  month: number;
  paidGrossCents: number;
  paidNetCents: number;
  /** Ausstehend und erwartet, brutto */
  expectedGrossCents: number;
  entries: DividendEntry[];
}

export interface DividendCalendar {
  year: number;
  /** Gewähltes Depot; `null` = alle Depots */
  depotId: number | null;
  /** Jahre mit Daten (absteigend), inkl. des aktuellen */
  years: number[];
  /** Erwartete Dividenden gibt es nur für das laufende Jahr */
  isCurrentYear: boolean;
  months: DividendMonth[];
  paidGrossCents: number;
  paidNetCents: number;
  expectedGrossCents: number;
  /** Gehaltene Wertpapiere ohne Dividendenhistorie (kein Kürzel bzw. noch nicht abgerufen) */
  withoutHistory: string[];
}
