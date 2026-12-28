import type {
  CostSource,
  MonthlyFigures,
  Overview,
  Position,
  PriceCheck,
  PriceSource,
  Transaction,
  ValueHistory,
  ValuePoint,
} from '../../shared/api-types.js';
import { tradingDaysBetween } from './trading-days.js';

export interface PriceRow {
  isin: string;
  date: string;
  price: number;
  source: PriceSource;
}

export interface SecurityRow {
  isin: string;
  name: string;
  priceEntity: string | null;
  onlinePrices?: boolean;
  priceSymbol?: string | null;
  resolvedSymbol?: string | null;
}

/** Bestand laut Depotauszug – dient zur Plausibilitätsprüfung. */
export interface StatementRow {
  date: string;
  isin: string;
  quantity: number;
}

/**
 * Depotauszug als Startpunkt: Bestände zum Stichtag, bewertet mit dem Kurswert des Auszugs.
 * Ein eingetragener Einstandskurs (`costPrice`, EUR je Stück) ersetzt den Kurswert als
 * Einstandswert dieser Stücke – auch für FIFO bei späteren Verkäufen.
 */
export interface StartPoint {
  date: string;
  positions: { isin: string; quantity: number; costCents: number; costPrice?: number | null }[];
}

export interface PortfolioInput {
  year: number;
  /** ISO-Datum von „heute“ */
  today: string;
  transactions: Transaction[];
  prices: PriceRow[];
  securities: SecurityRow[];
  /** Positionen der Depotauszüge – geprüft wird der jüngste bis zum Bewertungsstichtag */
  statement: StatementRow[];
  exemptionCents: number;
  start?: StartPoint | null;
  depotId?: number | null;
}

interface Lot {
  quantity: number;
  costCents: number;
  /** Herkunft des Einstandswerts */
  origin: CostSource;
}

interface State {
  lots: Lot[];
  buysCents: number;
  sellsCents: number;
  realizedCents: number;
  dividendsNetCents: number;
  startQuantity: number;
  startCostCents: number;
  /** Kurswert der Stücke aus dem Startpunkt laut Depotauszug */
  startMarketCents: number;
  /** Eingetragener Einstandskurs der Stücke aus dem Startpunkt */
  costPrice: number | null;
  /** Das Wertpapier ist im Startpunkt enthalten */
  inStart: boolean;
}

/** Übersicht ohne den internen Zinsfuß – ihn ergänzt der Service depotübergreifend (`irr.ts`). */
export type PortfolioOverview = Omit<Overview, 'irr'>;

const EPSILON = 1e-9;
/** Bei mehreren Kursen desselben Tages gewinnt der höchste Rang. */
const SOURCE_RANK: Record<PriceSource, number> = { document: 0, yahoo: 1, ha: 2, manual: 3 };

/**
 * Ein Kurs gilt als veraltet, wenn er älter als so viele Börsentage ist. Online-Kurse werden
 * täglich abgerufen; drei Börsentage überbrücken einen ausgefallenen Abruf samt Wochenende.
 */
export const STALE_AFTER_TRADING_DAYS = 3;
/**
 * Weicht der Online-Kurs am Stichtag eines Depotauszugs um mehr als so viel Prozent vom Kurs des
 * Auszugs ab, passt das Kürzel vermutlich nicht (anderer Handelsplatz, andere Anteilsklasse …).
 * Kurse verschiedener Börsenplätze liegen sonst meist innerhalb von 1 %.
 */
export const PRICE_CHECK_THRESHOLD_PCT = 5;

export const pct = (gain: number, base: number): number | null =>
  base > 0 ? Math.round((gain / base) * 10000) / 100 : null;

/** Startpunkt ohne eingetragenen Einstandskurs hat Vorrang – er ist noch zu korrigieren. */
const COST_SOURCE_RANK: Record<CostSource, number> = { transactions: 0, manual: 1, start: 2 };
const costSourceOf = (lots: Lot[]): CostSource =>
  lots.reduce<CostSource>(
    (found, lot) => (COST_SOURCE_RANK[lot.origin] > COST_SOURCE_RANK[found] ? lot.origin : found),
    'transactions',
  );

/**
 * Entnimmt `quantity` Stück nach FIFO (zuerst gekaufte zuerst) und liefert deren Einstandswert
 * sowie die Stückzahl, für die kein Bestand vorhanden war.
 */
function consumeLots(lots: Lot[], quantity: number): { costCents: number; remaining: number } {
  let remaining = quantity;
  let costCents = 0;
  while (remaining > EPSILON && lots.length > 0) {
    const lot = lots[0]!;
    if (lot.quantity <= remaining + EPSILON) {
      costCents += lot.costCents;
      remaining -= lot.quantity;
      lots.shift();
    } else {
      const part = Math.round(lot.costCents * (remaining / lot.quantity));
      costCents += part;
      lot.costCents -= part;
      lot.quantity -= remaining;
      remaining = 0;
    }
  }
  return { costCents, remaining };
}

/** Posten aus dem Startpunkt; ein eingetragener Einstandskurs ersetzt den Kurswert des Auszugs. */
function startLot(position: StartPoint['positions'][number]): Lot {
  const costPrice = position.costPrice && position.costPrice > 0 ? position.costPrice : null;
  return {
    quantity: position.quantity,
    // Eingetragener Einstandskurs (z. B. aus der ING-App) statt Kurswert zum Stichtag
    costCents: costPrice ? Math.round(position.quantity * costPrice * 100) : position.costCents,
    origin: costPrice ? 'manual' : 'start',
  };
}

const quantityOf = (lots: Lot[]): number => lots.reduce((sum, lot) => sum + lot.quantity, 0);
const costOf = (lots: Lot[]): number => lots.reduce((sum, lot) => sum + lot.costCents, 0);

/** Buchungen, die Stücke zuführen bzw. abgeben */
export const isInflow = (tx: Transaction): boolean =>
  tx.type === 'buy' || tx.type === 'opening' || tx.type === 'exchange_in';
export const isOutflow = (tx: Transaction): boolean =>
  tx.type === 'sell' || tx.type === 'exchange_out';

const formatQuantity = (quantity: number): string =>
  quantity.toLocaleString('de-DE', { maximumFractionDigits: 6 });

/** `2026-03-15` → `15.03.2026` */
export const formatDate = (iso: string): string => iso.split('-').reverse().join('.');

/** Sucht den jüngsten Kurs eines Wertpapiers bis einschließlich eines Tages. */
export function priceLookup(rows: PriceRow[]): (isin: string, date: string) => PriceRow | null {
  const prices = [...rows].sort(
    (a, b) => a.date.localeCompare(b.date) || SOURCE_RANK[a.source] - SOURCE_RANK[b.source],
  );
  return (isin, date) => {
    let found: PriceRow | null = null;
    for (const price of prices) {
      if (price.date > date) break;
      if (price.isin === isin) found = price;
    }
    return found;
  };
}

/**
 * Vergleicht den jüngsten Depotauszug bis `asOf` (nach dem Startpunkt) mit dem Bestand aus
 * Startpunkt und Buchungen; liefert die abweichenden Wertpapiere.
 */
export function statementMismatches(
  input: Pick<PortfolioInput, 'statement' | 'start' | 'transactions'>,
  asOf: string,
): { date: string | null; rows: { isin: string; quantity: number; computed: number }[] } {
  const start = input.start ?? null;
  const date =
    input.statement
      .map((row) => row.date)
      .filter((d) => d <= asOf && (!start || d > start.date))
      .sort()
      .at(-1) ?? null;
  const rows: { isin: string; quantity: number; computed: number }[] = [];
  for (const row of input.statement) {
    if (row.date !== date) continue;
    let computed = start?.positions.find((p) => p.isin === row.isin)?.quantity ?? 0;
    for (const tx of input.transactions) {
      if (tx.isin !== row.isin || tx.date > row.date || (start && tx.date <= start.date)) continue;
      if (isInflow(tx)) computed += tx.quantity;
      else if (isOutflow(tx)) computed -= tx.quantity;
    }
    if (Math.abs(computed - row.quantity) > 1e-4) {
      rows.push({ isin: row.isin, quantity: row.quantity, computed });
    }
  }
  return { date, rows };
}

function emptyMonthly(): MonthlyFigures[] {
  return Array.from({ length: 12 }, (_, i) => ({
    month: i + 1,
    investedCents: 0,
    dividendsNetCents: 0,
    realizedCents: 0,
  }));
}

/**
 * Berechnet die Jahresübersicht eines Depots: Bestände und Einstandswerte nach FIFO, realisierte
 * Gewinne, Dividenden sowie Kursgewinne seit Kauf und seit Periodenbeginn.
 *
 * Mit Startpunkt zählen nur Buchungen nach dessen Stichtag; die Bestände des Depotauszugs gehen
 * mit ihrem Kurswert als Einstandswert in die Rechnung ein.
 */
export function computeOverview(input: PortfolioInput): PortfolioOverview {
  const currentYear = Number(input.today.slice(0, 4));
  const start = input.start ?? null;
  const startYear = start ? Number(start.date.slice(0, 4)) : null;
  const year = startYear !== null ? Math.max(input.year, startYear) : input.year;
  const yearStart = `${year}-01-01`;
  const previousEnd = `${year - 1}-12-31`;
  // Liegt der Startpunkt im Jahr, beginnt der Auswertungszeitraum an seinem Stichtag
  const startInYear = start !== null && start.date >= yearStart;
  const periodStart = startInYear ? start.date : yearStart;
  const asOf = year < currentYear ? `${year}-12-31` : input.today;
  const warnings: string[] = [];
  /**
   * Hinweise auf Lücken in der Historie (fehlende Käufe, Kurse, Abweichungen zum Auszug). Mit
   * Startpunkt hat der Nutzer bewusst ab einem Depotauszug begonnen – dann entfallen sie.
   */
  const gapWarning = (message: string): void => {
    if (!start) warnings.push(message);
  };

  const names = new Map(input.securities.map((s) => [s.isin, s]));
  const nameOf = (isin: string): string => names.get(isin)?.name ?? isin;

  const priceAt = priceLookup(input.prices);

  /** Kurs eines Tages aus genau einer Quelle */
  const exactPrices = new Map(input.prices.map((p) => [`${p.isin}|${p.date}|${p.source}`, p]));
  /**
   * Vergleicht den Online-Kurs mit dem Kurs des jüngsten Depotauszugs (bis `asOf`), zu dessen
   * Stichtag auch ein Online-Kurs vorliegt; meldet nur starke Abweichungen.
   */
  const priceCheckOf = (isin: string): PriceCheck | null => {
    const dates = [
      ...new Set(
        input.statement.filter((r) => r.isin === isin && r.date <= asOf).map((r) => r.date),
      ),
    ].sort((a, b) => b.localeCompare(a));
    for (const date of dates) {
      const documentPrice = exactPrices.get(`${isin}|${date}|document`)?.price;
      const onlinePrice = exactPrices.get(`${isin}|${date}|yahoo`)?.price;
      if (!documentPrice || !onlinePrice) continue;
      const deviationPct = Math.round((onlinePrice / documentPrice - 1) * 1000) / 10;
      return Math.abs(deviationPct) > PRICE_CHECK_THRESHOLD_PCT
        ? { date, documentPrice, onlinePrice, deviationPct }
        : null;
    }
    return null;
  };

  // Buchungen bis einschließlich Stichtag stecken bereits im Bestand des Startpunkts
  const relevant = input.transactions.filter((tx) => !start || tx.date > start.date);
  const transactions = relevant
    .filter((tx) => tx.date <= asOf)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);

  const states = new Map<string, State>();
  const stateOf = (isin: string): State => {
    let state = states.get(isin);
    if (!state) {
      state = {
        lots: [],
        buysCents: 0,
        sellsCents: 0,
        realizedCents: 0,
        dividendsNetCents: 0,
        startQuantity: 0,
        startCostCents: 0,
        startMarketCents: 0,
        costPrice: null,
        inStart: false,
      };
      states.set(isin, state);
    }
    return state;
  };

  for (const position of start?.positions ?? []) {
    if (position.quantity <= EPSILON) continue;
    const state = stateOf(position.isin);
    const costPrice = position.costPrice && position.costPrice > 0 ? position.costPrice : null;
    state.inStart = true;
    state.costPrice = costPrice;
    state.startMarketCents = position.costCents;
    state.lots.push(startLot(position));
    if (position.costCents === 0 && !costPrice) {
      warnings.push(
        `Startpunkt ${formatDate(start!.date)}: Für ${nameOf(position.isin)} enthält der ` +
          'Depotauszug keinen Kurswert – Einstandswert 0 €.',
      );
    }
  }

  const monthly = emptyMonthly();
  const monthOf = (date: string): MonthlyFigures => monthly[Number(date.slice(5, 7)) - 1]!;

  const totals = {
    investedGrossCents: 0,
    investedNetCents: 0,
    feesCents: 0,
    realizedCents: 0,
    dividendsGrossCents: 0,
    dividendsNetCents: 0,
    taxesCents: 0,
    advanceLumpSumCents: 0,
  };

  let snapshotTaken = false;
  const takeSnapshot = (): void => {
    snapshotTaken = true;
    for (const state of states.values()) {
      state.startQuantity = quantityOf(state.lots);
      state.startCostCents = costOf(state.lots);
    }
  };
  // Startpunkt im Jahr: Anfangsbestand ist der Bestand des Depotauszugs
  if (startInYear) takeSnapshot();

  for (const tx of transactions) {
    const inYear = tx.date >= yearStart;
    if (inYear && !snapshotTaken) takeSnapshot();
    const state = stateOf(tx.isin);

    if (isInflow(tx)) {
      state.lots.push({ quantity: tx.quantity, costCents: tx.totalCents, origin: 'transactions' });
      if (inYear) {
        // Für den Kursgewinn seit Jahresbeginn zählt auch ein Umtausch als Zugang …
        state.buysCents += tx.totalCents;
      }
      // … als Investition aber nicht – es fließt kein Geld
      if (inYear && tx.type !== 'exchange_in') {
        totals.investedGrossCents += tx.totalCents;
        totals.investedNetCents += tx.totalCents;
        totals.feesCents += tx.feeCents;
        monthOf(tx.date).investedCents += tx.totalCents;
      }
    } else if (isOutflow(tx)) {
      const exchange = tx.type === 'exchange_out';
      const proceedsCents = tx.grossCents - tx.feeCents;
      const { costCents, remaining } = consumeLots(state.lots, tx.quantity);
      const covered = remaining > EPSILON ? (tx.quantity - remaining) / tx.quantity : 1;
      // Die Bank kennt die vollständige Kaufhistorie – ihr Ergebnis hat Vorrang vor FIFO
      const reported = tx.gainCents ?? null;
      if (remaining > EPSILON && reported === null) {
        gapWarning(
          `${exchange ? 'Umtausch' : 'Verkauf'} von ${nameOf(tx.isin)} am ${formatDate(tx.date)}: Für ` +
            `${formatQuantity(remaining)} Stück fehlt der Kauf. Bitte ältere Kaufabrechnungen ` +
            'importieren, einen Startbestand erfassen oder einen früheren Depotauszug als ' +
            'Startpunkt wählen – der Gewinn dieser Stücke ist nicht berücksichtigt.',
        );
      }
      const realizedCents = reported ?? Math.round(proceedsCents * covered) - costCents;
      if (inYear) {
        // Nur Stücke mit bekanntem Bestand gehen in den Kursgewinn seit Jahresbeginn ein
        state.sellsCents += Math.round(proceedsCents * covered);
        state.realizedCents += realizedCents;
        totals.realizedCents += realizedCents;
        if (!exchange) totals.investedNetCents -= proceedsCents;
        totals.feesCents += tx.feeCents;
        totals.taxesCents += tx.taxCents;
        monthOf(tx.date).realizedCents += realizedCents;
      }
    } else if (tx.type === 'advance_lump_sum') {
      if (inYear) {
        totals.advanceLumpSumCents += tx.grossCents;
        totals.taxesCents += tx.taxCents;
      }
    } else if (inYear) {
      state.dividendsNetCents += tx.totalCents;
      totals.dividendsGrossCents += tx.grossCents;
      totals.dividendsNetCents += tx.totalCents;
      totals.taxesCents += tx.taxCents;
      monthOf(tx.date).dividendsNetCents += tx.totalCents;
    }
  }
  // Keine Buchung im Jahr: der Bestand zum Stichtag ist zugleich der Anfangsbestand
  if (!snapshotTaken) takeSnapshot();

  const positions: Position[] = [];
  for (const [isin, state] of states) {
    const quantity = quantityOf(state.lots);
    const held = quantity > EPSILON;
    const costCents = held ? costOf(state.lots) : 0;
    const price = held ? priceAt(isin, asOf) : null;
    if (held && isin.startsWith('WKN:')) {
      warnings.push(
        `Umtausch in ${nameOf(isin)}: Die ISIN ist noch unbekannt. Das Wertpapier wird automatisch ` +
          'zugeordnet, sobald ein Dokument mit seiner WKN importiert wird (z. B. ein Depotauszug).',
      );
    } else if (held && !price) {
      gapWarning(`Für ${nameOf(isin)} ist kein Kurs bekannt – bewertet zum Einstandswert.`);
    }
    const valueCents = price ? Math.round(quantity * price.price * 100) : costCents;
    const priceAgeDays = price ? tradingDaysBetween(price.date, asOf) : null;

    let startValueCents = 0;
    if (state.startQuantity > EPSILON) {
      const startPrice = startInYear ? null : priceAt(isin, previousEnd);
      if (startPrice) {
        startValueCents = Math.round(state.startQuantity * startPrice.price * 100);
      } else if (startInYear) {
        // „Seit Startpunkt“ rechnet mit dem Kurswert des Auszugs, nicht mit dem Einstandswert
        startValueCents = state.startMarketCents;
      } else {
        startValueCents = state.startCostCents;
        gapWarning(
          `Für ${nameOf(isin)} fehlt ein Kurs zum ${formatDate(previousEnd)} – der Kursgewinn ` +
            'seit Jahresbeginn rechnet ersatzweise mit dem Einstandswert. Der ' +
            'Jahresdepotauszug liefert diesen Kurs.',
        );
      }
    }
    const ytdBaseCents = startValueCents + state.buysCents;
    const ytdGainCents = valueCents + state.sellsCents - ytdBaseCents;
    const active =
      held || state.realizedCents !== 0 || state.dividendsNetCents !== 0 || state.sellsCents !== 0;
    if (!active) continue;

    positions.push({
      isin,
      name: nameOf(isin),
      quantity: held ? Math.round(quantity * 1e6) / 1e6 : 0,
      costCents,
      costSource: costSourceOf(state.lots),
      costPrice: state.costPrice,
      startDepotId: state.inStart ? (input.depotId ?? null) : null,
      price: price?.price ?? null,
      priceDate: price?.date ?? null,
      priceSource: price?.source ?? null,
      priceAgeDays,
      priceStale: priceAgeDays !== null && priceAgeDays > STALE_AFTER_TRADING_DAYS,
      priceCheck: held ? priceCheckOf(isin) : null,
      priceEntity: names.get(isin)?.priceEntity ?? null,
      onlinePrices: names.get(isin)?.onlinePrices ?? true,
      priceSymbol: names.get(isin)?.priceSymbol ?? null,
      resolvedSymbol: names.get(isin)?.resolvedSymbol ?? null,
      valueCents,
      gainCents: valueCents - costCents,
      gainPct: pct(valueCents - costCents, costCents),
      ytdGainCents,
      ytdGainPct: pct(ytdGainCents, ytdBaseCents),
      ytdBaseCents,
      realizedCents: state.realizedCents,
      dividendsNetCents: state.dividendsNetCents,
    });
  }
  sortPositions(positions);

  // Bestand laut Depotauszug mit dem aus Startpunkt und Buchungen berechneten vergleichen
  const check = statementMismatches(input, asOf);
  const mismatches = check.rows.map(
    (row) =>
      `${formatQuantity(row.quantity)} Stück ${nameOf(row.isin)} ` +
      `(aus den Abrechnungen: ${formatQuantity(row.computed)})`,
  );
  if (mismatches.length > 0) {
    const shown = mismatches.slice(0, 3).join(', ');
    const more = mismatches.length > 3 ? ` und ${mismatches.length - 3} weitere` : '';
    gapWarning(
      `Depotauszug vom ${formatDate(check.date!)}: Der Bestand passt bei ` +
        `${mismatches.length === 1 ? 'einem Wertpapier' : `${mismatches.length} Wertpapieren`} ` +
        `nicht zu den Abrechnungen – ${shown}${more}. Es fehlen Abrechnungen oder ein ` +
        'Startbestand. Alternativ unter „Depots“ einen Depotauszug als Startpunkt wählen.',
    );
  }

  const years = new Set(relevant.map((tx) => Number(tx.date.slice(0, 4))));
  years.add(currentYear);
  if (startYear !== null) years.add(startYear);

  return summarize({
    year,
    depotId: input.depotId ?? null,
    startDate: start?.date ?? null,
    periodStart,
    years: [...years].filter((y) => startYear === null || y >= startYear),
    asOf,
    totals,
    exemptionCents: input.exemptionCents,
    positions,
    monthly,
    warnings,
  });
}

function sortPositions(positions: Position[]): void {
  positions.sort((a, b) => b.valueCents - a.valueCents || a.name.localeCompare(b.name, 'de'));
}

interface Parts {
  year: number;
  depotId: number | null;
  startDate: string | null;
  periodStart: string;
  years: number[];
  asOf: string;
  totals: Pick<
    Overview,
    | 'investedGrossCents'
    | 'investedNetCents'
    | 'feesCents'
    | 'realizedCents'
    | 'dividendsGrossCents'
    | 'dividendsNetCents'
    | 'taxesCents'
    | 'advanceLumpSumCents'
  >;
  exemptionCents: number;
  positions: Position[];
  monthly: MonthlyFigures[];
  warnings: string[];
}

/** Bildet Depotwert, Kursgewinne und Freistellungsauftrag aus den Positionen. */
function summarize(parts: Parts): PortfolioOverview {
  const sum = (pick: (p: Position) => number): number =>
    parts.positions.reduce((total, p) => total + pick(p), 0);
  const valueCents = sum((p) => p.valueCents);
  const costCents = sum((p) => p.costCents);
  const ytdGainCents = sum((p) => p.ytdGainCents);
  const ytdBaseCents = sum((p) => p.ytdBaseCents);
  const { totals } = parts;

  return {
    year: parts.year,
    depotId: parts.depotId,
    startDate: parts.startDate,
    periodStart: parts.periodStart,
    years: [...new Set(parts.years)].sort((a, b) => b - a),
    asOf: parts.asOf,
    ...totals,
    valueCents,
    costCents,
    gainCents: valueCents - costCents,
    gainPct: pct(valueCents - costCents, costCents),
    ytdGainCents,
    ytdGainPct: pct(ytdGainCents, ytdBaseCents),
    exemptionCents: parts.exemptionCents,
    exemptionUsedCents: Math.max(
      0,
      totals.dividendsGrossCents + totals.realizedCents + totals.advanceLumpSumCents,
    ),
    positions: parts.positions,
    monthly: parts.monthly,
    warnings: [...new Set(parts.warnings)],
  };
}

/**
 * Fasst die Übersichten mehrerer Depots zusammen. Positionen derselben ISIN werden addiert;
 * Hinweise erhalten den Depotnamen als Präfix.
 */
export function mergeOverviews(
  parts: { name: string; overview: PortfolioOverview }[],
  base: { year: number; today: string; exemptionCents: number },
): PortfolioOverview {
  if (parts.length === 1) return { ...parts[0]!.overview, depotId: null };
  if (parts.length === 0) {
    return computeOverview({
      ...base,
      transactions: [],
      prices: [],
      securities: [],
      statement: [],
    });
  }

  const overviews = parts.map((p) => p.overview);
  const keys = [
    'investedGrossCents',
    'investedNetCents',
    'feesCents',
    'realizedCents',
    'dividendsGrossCents',
    'dividendsNetCents',
    'taxesCents',
    'advanceLumpSumCents',
  ] as const;
  const totals = Object.fromEntries(
    keys.map((key) => [key, overviews.reduce((sum, o) => sum + o[key], 0)]),
  ) as Parts['totals'];

  const positions = new Map<string, Position>();
  const ambiguous = new Set<string>();
  for (const overview of overviews) {
    for (const p of overview.positions) {
      const existing = positions.get(p.isin);
      if (!existing) {
        positions.set(p.isin, { ...p });
        continue;
      }
      existing.quantity = Math.round((existing.quantity + p.quantity) * 1e6) / 1e6;
      existing.costCents += p.costCents;
      existing.valueCents += p.valueCents;
      existing.gainCents += p.gainCents;
      existing.ytdGainCents += p.ytdGainCents;
      existing.ytdBaseCents += p.ytdBaseCents;
      existing.realizedCents += p.realizedCents;
      existing.dividendsNetCents += p.dividendsNetCents;
      if (COST_SOURCE_RANK[p.costSource] > COST_SOURCE_RANK[existing.costSource]) {
        existing.costSource = p.costSource;
      }
      if (existing.startDepotId === null) {
        existing.startDepotId = p.startDepotId;
        existing.costPrice = p.costPrice;
      } else if (p.startDepotId !== null) {
        // Einstandskurs je Depot – eindeutig nur, solange ihn ein einziges Depot liefert
        ambiguous.add(p.isin);
      }
      if (existing.price === null && p.price !== null) {
        existing.price = p.price;
        existing.priceDate = p.priceDate;
        existing.priceSource = p.priceSource;
        existing.priceAgeDays = p.priceAgeDays;
        existing.priceStale = p.priceStale;
      }
      existing.priceCheck ??= p.priceCheck;
    }
  }
  const merged = [...positions.values()].map((p) => ({
    ...p,
    ...(ambiguous.has(p.isin) ? { startDepotId: null, costPrice: null } : {}),
    gainPct: pct(p.gainCents, p.costCents),
    ytdGainPct: pct(p.ytdGainCents, p.ytdBaseCents),
  }));
  sortPositions(merged);

  const monthly = emptyMonthly();
  for (const overview of overviews) {
    overview.monthly.forEach((m, i) => {
      monthly[i]!.investedCents += m.investedCents;
      monthly[i]!.dividendsNetCents += m.dividendsNetCents;
      monthly[i]!.realizedCents += m.realizedCents;
    });
  }

  return summarize({
    year: base.year,
    depotId: null,
    startDate:
      overviews
        .map((o) => o.startDate)
        .filter((d): d is string => d !== null)
        .sort()[0] ?? null,
    // Frühester Beginn – Depots ohne Startpunkt im Jahr beginnen am 01.01.
    periodStart: overviews.map((o) => o.periodStart).sort()[0]!,
    years: overviews.flatMap((o) => o.years),
    asOf: overviews[0]!.asOf,
    totals,
    exemptionCents: base.exemptionCents,
    positions: merged,
    monthly,
    warnings: parts.flatMap(({ name, overview }) => overview.warnings.map((w) => `${name}: ${w}`)),
  });
}

// ---- Verlauf des Depotwerts ----

/** Historischer Tagesschlusskurs (EUR) aus dem Nachladen bei Yahoo Finance */
export interface CloseRow {
  isin: string;
  date: string;
  price: number;
}

export interface HistoryInput {
  /** Erster und letzter Tag des Verlaufs (ISO-Daten, einschließlich) */
  from: string;
  to: string;
  transactions: Transaction[];
  start?: StartPoint | null;
  prices: PriceRow[];
  closes: CloseRow[];
}

/** Nachgeladene Schlusskurse stehen hinter allen anderen Kursen desselben Tages zurück. */
const CLOSE_RANK = -1;

/** `2026-03-15` → `2026-03-16` */
const nextDay = (iso: string): string => {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
};

const isWeekend = (iso: string): boolean => {
  const weekday = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return weekday === 0 || weekday === 6;
};

/** Kurse je Wertpapier, nach Datum sortiert; je Tag gilt die Quelle mit dem höchsten Rang. */
function priceSeries(
  prices: PriceRow[],
  closes: CloseRow[],
): Map<string, { date: string; price: number }[]> {
  const best = new Map<string, { isin: string; date: string; price: number; rank: number }>();
  const add = (isin: string, date: string, price: number, rank: number): void => {
    const key = `${isin}|${date}`;
    const existing = best.get(key);
    if (!existing || rank >= existing.rank) best.set(key, { isin, date, price, rank });
  };
  for (const close of closes) add(close.isin, close.date, close.price, CLOSE_RANK);
  for (const price of prices) add(price.isin, price.date, price.price, SOURCE_RANK[price.source]);

  const series = new Map<string, { date: string; price: number }[]>();
  for (const entry of best.values()) {
    let list = series.get(entry.isin);
    if (!list) {
      list = [];
      series.set(entry.isin, list);
    }
    list.push({ date: entry.date, price: entry.price });
  }
  for (const list of series.values()) list.sort((a, b) => a.date.localeCompare(b.date));
  return series;
}

/**
 * Depotwert und investiertes Kapital (Einstandswert des Bestands, FIFO) für jeden Kalendertag von
 * `from` bis `to`. Bewertet wird mit dem letzten bekannten Kurs bis zu diesem Tag – nachgeladene
 * Schlusskurse, Online-Kurse, Kurse aus Dokumenten usw.; ohne Kurs mit dem Einstandswert (wie die
 * Übersicht). Mit Startpunkt beginnt der Bestand an dessen Stichtag.
 */
export function computeValueHistory(input: HistoryInput): ValuePoint[] {
  const start = input.start ?? null;
  const transactions = input.transactions
    .filter((tx) => (!start || tx.date > start.date) && tx.date <= input.to)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const series = priceSeries(input.prices, input.closes);

  const holdings = new Map<string, Lot[]>();
  const lotsOf = (isin: string): Lot[] => {
    let lots = holdings.get(isin);
    if (!lots) {
      lots = [];
      holdings.set(isin, lots);
    }
    return lots;
  };
  /** Index des letzten Kurses bis zum aktuellen Tag je Wertpapier (Tage laufen nur vorwärts) */
  const cursors = new Map<string, number>();
  const priceOn = (isin: string, day: string): number | null => {
    const list = series.get(isin);
    if (!list) return null;
    let index = cursors.get(isin) ?? -1;
    while (index + 1 < list.length && list[index + 1]!.date <= day) index++;
    cursors.set(isin, index);
    return index >= 0 ? list[index]!.price : null;
  };

  let startApplied = start === null;
  let next = 0;
  const points: ValuePoint[] = [];
  for (let day = input.from; day <= input.to; day = nextDay(day)) {
    if (!startApplied && start!.date <= day) {
      startApplied = true;
      for (const position of start!.positions) {
        if (position.quantity > EPSILON) lotsOf(position.isin).push(startLot(position));
      }
    }
    while (next < transactions.length && transactions[next]!.date <= day) {
      const tx = transactions[next++]!;
      if (isInflow(tx)) {
        lotsOf(tx.isin).push({
          quantity: tx.quantity,
          costCents: tx.totalCents,
          origin: 'transactions',
        });
      } else if (isOutflow(tx)) {
        consumeLots(lotsOf(tx.isin), tx.quantity);
      }
    }

    let valueCents = 0;
    let costCents = 0;
    for (const [isin, lots] of holdings) {
      const quantity = quantityOf(lots);
      if (quantity <= EPSILON) continue;
      const cost = costOf(lots);
      const price = priceOn(isin, day);
      costCents += cost;
      valueCents += price === null ? cost : Math.round(quantity * price * 100);
    }
    points.push({ date: day, valueCents, costCents });
  }
  return points;
}

/** Kursgewinn eines Depots über einen Zeitraum */
export interface PeriodGain {
  gainCents: number;
  /** Bezugsgröße für die Prozentangabe: Anfangswert plus Käufe im Zeitraum */
  baseCents: number;
  /** Wertpapiere ohne brauchbaren Kurs zu Beginn – sie fehlen in den Beträgen */
  excluded: string[];
}

/**
 * Kursgewinn von `from` (Schlusskurs) bis `to`, gerechnet wie der Kursgewinn seit Jahresbeginn:
 * Endwert + Verkäufe − Anfangswert − Käufe. Ein- und Auszahlungen verfälschen ihn daher nicht.
 * Liegt der Startpunkt im Zeitraum, beginnt die Rechnung an dessen Stichtag.
 *
 * Fehlt zu Beginn ein Kurs oder ist er veraltet, bleibt das Wertpapier außen vor: Sonst fiele der
 * Gewinn vieler Wochen oder Monate in diesen Zeitraum.
 */
export function computePeriodGain(input: HistoryInput): PeriodGain {
  const start = input.start ?? null;
  const result: PeriodGain = { gainCents: 0, baseCents: 0, excluded: [] };
  if (start && start.date > input.to) return result;
  const from = start && start.date > input.from ? start.date : input.from;
  const series = priceSeries(input.prices, input.closes);
  const priceOn = (isin: string, day: string): { date: string; price: number } | null =>
    series.get(isin)?.findLast((p) => p.date <= day) ?? null;

  const lotsByIsin = new Map<string, Lot[]>();
  for (const position of start?.positions ?? []) {
    if (position.quantity > EPSILON) lotsByIsin.set(position.isin, [startLot(position)]);
  }
  const byIsin = new Map<string, Transaction[]>();
  for (const tx of input.transactions) {
    if ((start && tx.date <= start.date) || tx.date > input.to) continue;
    byIsin.set(tx.isin, [...(byIsin.get(tx.isin) ?? []), tx]);
  }

  for (const isin of new Set([...lotsByIsin.keys(), ...byIsin.keys()])) {
    const lots = lotsByIsin.get(isin) ?? [];
    let buysCents = 0;
    let sellsCents = 0;
    let startQuantity: number | null = null;
    const transactions = (byIsin.get(isin) ?? []).sort(
      (a, b) => a.date.localeCompare(b.date) || a.id - b.id,
    );
    for (const tx of transactions) {
      const inPeriod = tx.date > from;
      if (inPeriod) startQuantity ??= quantityOf(lots);
      if (isInflow(tx)) {
        lots.push({ quantity: tx.quantity, costCents: tx.totalCents, origin: 'transactions' });
        if (inPeriod) buysCents += tx.totalCents;
      } else if (isOutflow(tx)) {
        const { remaining } = consumeLots(lots, tx.quantity);
        // Nur Stücke mit bekanntem Bestand zählen
        const covered = remaining > EPSILON ? (tx.quantity - remaining) / tx.quantity : 1;
        if (inPeriod) sellsCents += Math.round((tx.grossCents - tx.feeCents) * covered);
      }
    }
    const endQuantity = quantityOf(lots);
    startQuantity ??= endQuantity;

    let startValueCents = 0;
    if (startQuantity > EPSILON) {
      const price = priceOn(isin, from);
      if (!price || tradingDaysBetween(price.date, from) > STALE_AFTER_TRADING_DAYS) {
        result.excluded.push(isin);
        continue;
      }
      startValueCents = Math.round(startQuantity * price.price * 100);
    }
    let endValueCents = 0;
    if (endQuantity > EPSILON) {
      const price = priceOn(isin, input.to);
      endValueCents = price ? Math.round(endQuantity * price.price * 100) : costOf(lots);
    }
    result.baseCents += startValueCents + buysCents;
    result.gainCents += endValueCents + sellsCents - startValueCents - buysCents;
  }
  return result;
}

/** Ab so vielen Tagen zeigt der Verlauf nur noch einen Punkt je Woche */
export const WEEKLY_AFTER_DAYS = 400;

/**
 * Bereitet Tageswerte für das Chart auf: Tage vor dem ersten Bestand entfallen, ebenso
 * Wochenenden (ohne Handel); lange Zeiträume werden auf einen Punkt je Woche ausgedünnt. Der
 * letzte Tag (Stichtag) bleibt immer erhalten.
 */
export function samplePoints(points: ValuePoint[]): Pick<ValueHistory, 'interval' | 'points'> {
  const first = points.findIndex((p) => p.valueCents !== 0 || p.costCents !== 0);
  if (first < 0) return { interval: 'day', points: [] };
  const relevant = points.slice(first);
  const last = relevant.length - 1;
  const weekly = relevant.length > WEEKLY_AFTER_DAYS;
  return {
    interval: weekly ? 'week' : 'day',
    points: relevant.filter(
      (p, i) => i === last || (weekly ? (last - i) % 7 === 0 : !isWeekend(p.date)),
    ),
  };
}

/** Zeitraum, in dem ein Wertpapier im Bestand war; `to = null` = noch im Bestand. */
export interface HoldingPeriod {
  from: string;
  to: string | null;
}

/**
 * Erster und letzter Tag im Bestand je Wertpapier (aus Startpunkt und Buchungen) – dafür werden
 * historische Schlusskurse nachgeladen. Zwischenzeitliche Lücken zählen mit.
 */
export function holdingPeriods(
  transactions: Transaction[],
  start?: StartPoint | null,
): Map<string, HoldingPeriod> {
  const quantities = new Map<string, number>();
  const periods = new Map<string, HoldingPeriod>();
  const change = (isin: string, date: string, delta: number): void => {
    const before = quantities.get(isin) ?? 0;
    const after = before + delta;
    quantities.set(isin, after);
    const period = periods.get(isin);
    if (after > EPSILON) {
      if (period) period.to = null;
      else periods.set(isin, { from: date, to: null });
    } else if (before > EPSILON && period) {
      period.to = date;
    }
  };
  for (const position of start?.positions ?? []) {
    if (position.quantity > EPSILON) change(position.isin, start!.date, position.quantity);
  }
  const relevant = transactions
    .filter((tx) => !start || tx.date > start.date)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  for (const tx of relevant) {
    if (isInflow(tx)) change(tx.isin, tx.date, tx.quantity);
    else if (isOutflow(tx)) change(tx.isin, tx.date, -tx.quantity);
  }
  return periods;
}
