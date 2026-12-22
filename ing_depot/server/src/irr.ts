import type { Irr, IrrFigure, Transaction } from '../../shared/api-types.js';
import {
  formatDate,
  isInflow,
  isOutflow,
  priceLookup,
  statementMismatches,
  type PortfolioInput,
} from './portfolio.js';
import { daysBetween } from './trading-days.js';

/** Zahlung aus Sicht des Anlegers: negativ = eingezahlt, positiv = erhalten. */
export interface CashFlow {
  date: string;
  cents: number;
}

const QUANTITY_EPSILON = 1e-6;
/** Ab so vielen Tagen wird die Rendite pro Jahr angegeben. */
const DAYS_PER_YEAR = 365;

/** Suchbereich für den Wertfaktor des gesamten Zeitraums (Endwert je eingezahltem Euro) */
const MIN_FACTOR = 1e-6;
const MAX_FACTOR = 1e6;
const SCAN_STEPS = 4000;

const unavailable = (reason: string): IrrFigure => ({
  pct: null,
  annualized: false,
  from: null,
  to: null,
  reason,
});

/**
 * Interner Zinsfuß wie `XINTZINSFUSS`: der Zins, bei dem alle Zahlungen aufgezinst zusammen 0
 * ergeben. Zeiträume unter einem Jahr werden nicht auf ein Jahr hochgerechnet.
 */
export function solveIrr(cashFlows: CashFlow[]): IrrFigure {
  const flows = cashFlows
    .filter((flow) => flow.cents !== 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (flows.length === 0) return unavailable('Keine Bestände oder Buchungen im Zeitraum.');
  const from = flows[0]!.date;
  const to = flows.at(-1)!.date;
  const days = daysBetween(from, to);
  if (days === 0) return unavailable('Der Zeitraum ist noch zu kurz.');

  // Gesucht ist der Faktor x des gesamten Zeitraums, nicht der Jahreszins – so bleiben die Werte
  // auch bei sehr kurzen Zeiträumen in einem kleinen Bereich.
  const terms = flows.map((flow) => ({
    cents: flow.cents,
    exponent: daysBetween(flow.date, to) / days,
  }));
  const finalValue = (logFactor: number): number =>
    terms.reduce((sum, term) => sum + term.cents * Math.exp(logFactor * term.exponent), 0);

  const low = Math.log(MIN_FACTOR);
  const step = (Math.log(MAX_FACTOR) - low) / SCAN_STEPS;
  const brackets: [number, number][] = [];
  let previous = finalValue(low) > 0;
  for (let i = 1; i <= SCAN_STEPS; i++) {
    const positive = finalValue(low + i * step) > 0;
    if (positive !== previous) brackets.push([low + (i - 1) * step, low + i * step]);
    previous = positive;
  }
  // Wechseln die Zahlungen mehrfach das Vorzeichen, kann es mehrere Lösungen geben – oder keine
  if (brackets.length !== 1) {
    return unavailable('Für diese Zahlungen gibt es keinen eindeutigen Zinsfuß.');
  }

  let [left, right] = brackets[0]!;
  const leftPositive = finalValue(left) > 0;
  for (let i = 0; i < 60; i++) {
    const middle = (left + right) / 2;
    if (finalValue(middle) > 0 === leftPositive) left = middle;
    else right = middle;
  }
  const annualized = days >= DAYS_PER_YEAR;
  const rate = Math.expm1(((left + right) / 2) * (annualized ? DAYS_PER_YEAR / days : 1));
  // `+ 0` macht aus −0 eine 0
  return { pct: Math.round(rate * 10000) / 100 + 0, annualized, from, to, reason: null };
}

/** Zahlung einer Buchung nach Gebühren und Steuern; ein Umtausch bewegt nur die Steuer. */
const flowOf = (tx: Transaction): number => {
  if (tx.type === 'exchange_in') return 0;
  return tx.type === 'buy' || tx.type === 'opening' ? -tx.totalCents : tx.totalCents;
};

/** Sammelt die Zahlungen eines Zeitraums und die Gründe, die eine Berechnung verhindern. */
class Period {
  readonly flows: CashFlow[] = [];
  private readonly problems = new Map<string, Set<string>>();

  add(date: string, cents: number): void {
    this.flows.push({ date, cents });
  }

  block(problem: string, name: string): void {
    this.problems.set(problem, (this.problems.get(problem) ?? new Set()).add(name));
  }

  solve(): IrrFigure {
    const [first] = this.problems;
    if (!first) return solveIrr(this.flows);
    const [problem, names] = first;
    const more = names.size > 1 ? ` und ${names.size - 1} weitere` : '';
    return unavailable(`${problem}: ${[...names][0]}${more}.`);
  }
}

/**
 * Interner Zinsfuß seit Beginn und im gewählten Jahr. Die Zahlungen aller Depots werden gemeinsam
 * gerechnet – Zinsfüße einzelner Depots lassen sich weder addieren noch mitteln.
 *
 * Fehlen Käufe oder Kurse, gibt es statt eines falschen Werts eine Begründung.
 */
export function computeIrr(
  depots: PortfolioInput[],
  { year, asOf }: { year: number; asOf: string },
): Irr {
  const yearStart = `${year}-01-01`;
  const previousEnd = `${year - 1}-12-31`;
  const total = new Period();
  const inYear = new Period();

  for (const input of depots) {
    const start = input.start ?? null;
    const startInYear = start !== null && start.date >= yearStart;
    const names = new Map(input.securities.map((s) => [s.isin, s.name]));
    const nameOf = (isin: string): string => names.get(isin) ?? isin;
    const priceAt = priceLookup(input.prices);
    const quantities = new Map<string, number>();

    /** Bucht den Depotwert eines Tages: als Endwert (+1) oder als Anfangswert (−1) */
    const addValue = (periods: Period[], date: string, sign: 1 | -1): void => {
      for (const [isin, quantity] of quantities) {
        if (quantity <= QUANTITY_EPSILON) continue;
        const price = priceAt(isin, date);
        for (const period of periods) {
          if (price) period.add(date, sign * Math.round(quantity * price.price * 100));
          else period.block(`Kurs zum ${formatDate(date)} fehlt`, nameOf(isin));
        }
      }
    };

    // Startpunkt: Kurswert des Auszugs. Ein eingetragener Einstandskurs zählt hier nicht, da das
    // zugehörige Kaufdatum fehlt.
    for (const position of start?.positions ?? []) {
      if (position.quantity <= QUANTITY_EPSILON) continue;
      quantities.set(position.isin, position.quantity);
      for (const period of startInYear ? [total, inYear] : [total]) {
        if (position.costCents > 0) period.add(start!.date, -position.costCents);
        else period.block('Kurswert am Startpunkt fehlt', nameOf(position.isin));
      }
    }

    const transactions = input.transactions
      .filter((tx) => tx.date <= asOf && (!start || tx.date > start.date))
      // Am selben Tag Zugänge zuerst – die Reihenfolge der Importe sagt nichts über den Ablauf
      .sort((a, b) => a.date.localeCompare(b.date) || Number(isInflow(b)) - Number(isInflow(a)));

    let opened = startInYear;
    const openYear = (): void => {
      if (!opened) addValue([inYear], previousEnd, -1);
      opened = true;
    };
    for (const tx of transactions) {
      if (tx.date >= yearStart) openYear();
      const periods = tx.date >= yearStart ? [total, inYear] : [total];
      const held = quantities.get(tx.isin);
      if (isInflow(tx)) {
        quantities.set(tx.isin, (held ?? 0) + tx.quantity);
      } else if (isOutflow(tx)) {
        const rest = (held ?? 0) - tx.quantity;
        if (rest < -QUANTITY_EPSILON) {
          for (const period of periods) period.block('Käufe fehlen', nameOf(tx.isin));
        }
        quantities.set(tx.isin, Math.max(0, rest));
      } else if (held === undefined) {
        // Ertrag eines Wertpapiers, das nie im Bestand war: Mit Startpunkt wurde es davor
        // verkauft und bleibt außen vor, sonst fehlt der Kauf.
        if (!start) for (const period of periods) period.block('Käufe fehlen', nameOf(tx.isin));
        continue;
      }
      for (const period of periods) period.add(tx.date, flowOf(tx));
    }
    openYear();
    addValue([total, inYear], asOf, 1);

    const check = statementMismatches(input, asOf);
    for (const { isin } of check.rows) {
      for (const period of [total, inYear]) {
        period.block(
          `Bestand weicht vom Depotauszug vom ${formatDate(check.date!)} ab`,
          nameOf(isin),
        );
      }
    }
  }
  return { total: total.solve(), year: inYear.solve() };
}
