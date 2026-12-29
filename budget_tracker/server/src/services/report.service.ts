import type { DatabaseSync } from 'node:sqlite';
import { accountScope } from '../accounts.js';
import { amount, type CsvCell } from '../csv.js';
import { monthStart, nextMonthStart } from '../month.js';
import type {
  AccountBalance,
  BudgetSummary,
  CategoryKind,
  CategoryTotal,
  MonthlyReport,
  PeriodTotals,
  TrendMonth,
  TrendReport,
  YearlyCategory,
  YearlyMonth,
  YearlyReport,
} from '../../../shared/api-types.js';

/** Typ einer Kategorie im CSV-Export */
export const KIND_LABELS: Record<CategoryKind, string> = {
  expense: 'Ausgabe',
  income: 'Einnahme',
  transfer: 'Umbuchung',
  savings: 'Sparen',
};

const MONTH_NAMES = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
];

/**
 * Sparquote in Prozent der Einnahmen (eine Nachkommastelle); `null` ohne Einnahmen.
 * Gespart = Betrag der Sparen-Kategorien ohne Vorzeichen umgekehrt (Abbuchungen sind negativ).
 */
export function savingsRate(incomeCents: number, savingsCents: number): number | null {
  if (incomeCents <= 0) return null;
  return Math.round((-savingsCents / incomeCents) * 1000) / 10;
}

/**
 * Einnahmen = Summe der Kategorien vom Typ `income`, Ausgaben = Summe der Kategorien vom Typ
 * `expense` (Erstattungen mindern sie), Sparen = Summe der Kategorien vom Typ `savings`,
 * Saldo = alles zusammen (Einnahmen − Ausgaben − Sparen = frei verfügbarer Rest).
 * Umbuchungen zählen nicht.
 */
function periodTotals(rows: { kind: CategoryKind; totalCents: number }[]): PeriodTotals {
  let incomeCents = 0;
  let expenseCents = 0;
  let savingsCents = 0;
  for (const row of rows) {
    if (row.kind === 'income') incomeCents += row.totalCents;
    else if (row.kind === 'expense') expenseCents += row.totalCents;
    else if (row.kind === 'savings') savingsCents += row.totalCents;
  }
  return {
    incomeCents,
    expenseCents,
    savingsCents,
    balanceCents: incomeCents + expenseCents + savingsCents,
    savingsRate: savingsRate(incomeCents, savingsCents),
  };
}

/** Budget-Zeile einer Kategorie: nur Ausgabenkategorien haben ein Budget. */
const budgetOf = (kind: CategoryKind, budgetCents: unknown): number | null =>
  kind === 'expense' && budgetCents !== null && budgetCents !== undefined
    ? Number(budgetCents)
    : null;

/**
 * „Budget gesamt vs. ausgegeben“ über alle Kategorien mit Budget; `null` ohne Budgets.
 * Ausgegeben je Kategorie = Ausgaben abzüglich Erstattungen, mindestens 0.
 */
export function budgetSummary(categories: CategoryTotal[]): BudgetSummary | null {
  const budgeted = categories.filter((c) => c.budgetCents !== null);
  if (budgeted.length === 0) return null;
  return {
    budgetCents: budgeted.reduce((sum, c) => sum + c.budgetCents!, 0),
    spentCents: budgeted.reduce((sum, c) => sum + Math.max(0, -c.totalCents), 0),
  };
}

/**
 * Berechnet Monats- und Trendberichte aus den gespeicherten Transaktionen.
 * Umbuchungen (kind = 'transfer') werden ausgeschlossen.
 * Ohne `accountId` fließen alle Konten mit `include_in_reports = 1` ein.
 */
export class ReportService {
  constructor(private readonly db: DatabaseSync) {}

  /**
   * Monatsübersicht: Einnahmen, Ausgaben, Sparen, Saldo, Sparquote, Summen je Kategorie und
   * Budget gesamt vs. ausgegeben.
   */
  monthly(year: number, month: number, accountId?: number): MonthlyReport {
    const scope = accountScope(accountId);
    const categories = this.db
      .prepare(
        `SELECT c.id, c.name, c.color, c.kind, c.budget_cents,
                COALESCE(SUM(t.amount_cents), 0) AS total_cents,
                COUNT(t.id) AS count
         FROM categories c
         LEFT JOIN transactions t ON t.category_id = c.id
           AND t.booking_date >= ? AND t.booking_date < ?
           AND ${scope.sql}
         WHERE c.kind != 'transfer'
         GROUP BY c.id
         ORDER BY c.sort, c.name`,
      )
      .all(monthStart(year, month), nextMonthStart(year, month), ...scope.params) as {
      id: number;
      name: string;
      color: string;
      kind: CategoryKind;
      budget_cents: number | null;
      total_cents: number;
      count: number;
    }[];

    const categoryTotals: CategoryTotal[] = categories.map((row) => ({
      categoryId: Number(row['id']),
      name: row.name,
      color: row.color,
      kind: row.kind,
      totalCents: Number(row['total_cents']),
      count: Number(row['count']),
      budgetCents: budgetOf(row.kind, row.budget_cents),
    }));

    const accountBalances = this.accountBalances(year, month, accountId);
    return {
      year,
      month,
      ...periodTotals(categoryTotals),
      categories: categoryTotals,
      accountBalances,
      totalBalanceCents: accountBalances.length
        ? accountBalances.reduce((sum, b) => sum + b.balanceCents, 0)
        : null,
      budget: budgetSummary(categoryTotals),
    };
  }

  /**
   * Kontostand je Konto zum Ende des Monats: Neuer Saldo des jüngsten Auszugs bis einschließlich
   * zu diesem Monat. Ohne `accountId` alle Konten, die in „Alle Konten“ einfließen.
   */
  private accountBalances(year: number, month: number, accountId?: number): AccountBalance[] {
    const filter = accountId !== undefined ? 'a.id = ?' : 'a.include_in_reports = 1';
    const rows = this.db
      .prepare(
        `SELECT a.id, a.name, a.color, s.closing_cents, s.year, s.month
           FROM accounts a
           JOIN statements s ON s.id = (
             SELECT s2.id FROM statements s2
              WHERE s2.account_id = a.id AND s2.year * 12 + s2.month <= ?
              ORDER BY s2.year DESC, s2.month DESC LIMIT 1)
          WHERE ${filter}
          ORDER BY a.sort, a.id`,
      )
      .all(year * 12 + month, ...(accountId !== undefined ? [accountId] : []));
    return rows.map((row) => ({
      accountId: Number(row['id']),
      name: String(row['name']),
      color: String(row['color']),
      balanceCents: Number(row['closing_cents']),
      asOf: `${String(row['year'])}-${String(row['month']).padStart(2, '0')}`,
    }));
  }

  /**
   * Trend über mehrere Monate: Summen je Kategorie (Ausgaben, Sparen und Einnahmen).
   * from/to im Format `YYYY-MM`.
   */
  trend(from: string, to: string, accountId?: number): TrendReport {
    const scope = accountScope(accountId);
    // Kategorien laden (ohne Umbuchungen)
    const categories = (
      this.db
        .prepare(
          `SELECT id, name, color, kind, budget_cents FROM categories
            WHERE kind != 'transfer' ORDER BY sort, name`,
        )
        .all() as {
        id: number;
        name: string;
        color: string;
        kind: CategoryKind;
        budget_cents: number | null;
      }[]
    ).map(({ budget_cents, ...c }) => ({ ...c, budgetCents: budgetOf(c.kind, budget_cents) }));

    // Statement einmal vorbereiten statt je Monat
    const totalsStmt = this.db.prepare(
      `SELECT t.category_id, SUM(t.amount_cents) AS total_cents
       FROM transactions t
       WHERE t.booking_date >= ? AND t.booking_date < ?
         AND ${scope.sql}
       GROUP BY t.category_id
       HAVING total_cents != 0`,
    );

    const months: TrendMonth[] = [];
    let [year, month] = from.split('-').map(Number);
    for (let current = from; current <= to;) {
      const next = nextMonthStart(year, month);
      const totals = totalsStmt.all(monthStart(year, month), next, ...scope.params) as {
        category_id: number;
        total_cents: number;
      }[];
      months.push({
        month: current,
        totals: totals.map((t) => ({
          categoryId: Number(t.category_id),
          totalCents: Number(t.total_cents),
        })),
      });
      current = next.slice(0, 7);
      [year, month] = current.split('-').map(Number);
    }

    return { from, to, categories, months };
  }

  /**
   * Jahresübersicht: Einnahmen, Ausgaben, Sparen und Saldo je Monat, Summen und Monatsdurchschnitt je
   * Kategorie und die Summen des Vorjahres. Gezählt wird wie in {@link monthly}.
   */
  yearly(year: number, accountId?: number): YearlyReport {
    const scope = accountScope(accountId);
    const categories = this.db
      .prepare(
        "SELECT id, name, color, kind FROM categories WHERE kind != 'transfer' ORDER BY sort, name",
      )
      .all() as { id: number; name: string; color: string; kind: YearlyCategory['kind'] }[];

    // Summen je Kategorie und Monat für Vorjahr und Jahr in einer Abfrage
    const totals = this.db
      .prepare(
        `SELECT t.category_id,
                CAST(substr(t.booking_date, 1, 4) AS INTEGER) AS year,
                CAST(substr(t.booking_date, 6, 2) AS INTEGER) AS month,
                SUM(t.amount_cents) AS total_cents
           FROM transactions t
          WHERE t.booking_date >= ? AND t.booking_date < ?
            AND t.category_id IS NOT NULL
            AND ${scope.sql}
          GROUP BY t.category_id, year, month`,
      )
      .all(monthStart(year - 1, 1), monthStart(year + 1, 1), ...scope.params) as {
      category_id: number;
      year: number;
      month: number;
      total_cents: number;
    }[];

    const monthCount = Number(
      this.db
        .prepare(
          `SELECT COUNT(DISTINCT substr(t.booking_date, 1, 7)) AS n
             FROM transactions t
            WHERE t.booking_date >= ? AND t.booking_date < ? AND ${scope.sql}`,
        )
        .get(monthStart(year, 1), monthStart(year + 1, 1), ...scope.params)?.['n'] ?? 0,
    );

    const byCategory = new Map(
      categories.map((c) => [c.id, { months: new Array<number>(12).fill(0), previous: 0 }]),
    );
    for (const row of totals) {
      const entry = byCategory.get(Number(row.category_id));
      if (!entry) continue; // Umbuchungen
      const cents = Number(row.total_cents);
      if (Number(row.year) === year) entry.months[Number(row.month) - 1]! += cents;
      else entry.previous += cents;
    }

    const yearlyCategories: YearlyCategory[] = categories.map((c) => {
      const { months, previous } = byCategory.get(c.id)!;
      const totalCents = months.reduce((sum, cents) => sum + cents, 0);
      return {
        categoryId: c.id,
        name: c.name,
        color: c.color,
        kind: c.kind,
        months,
        totalCents,
        averageCents: monthCount ? Math.round(totalCents / monthCount) : 0,
        previousTotalCents: previous,
      };
    });

    const months: YearlyMonth[] = Array.from({ length: 12 }, (_, i) => ({
      month: i + 1,
      ...periodTotals(yearlyCategories.map((c) => ({ kind: c.kind, totalCents: c.months[i]! }))),
    }));

    return {
      year,
      ...periodTotals(yearlyCategories),
      months,
      monthCount,
      categories: yearlyCategories,
      previous: periodTotals(
        yearlyCategories.map((c) => ({ kind: c.kind, totalCents: c.previousTotalCents })),
      ),
    };
  }

  /**
   * Jahresübersicht als Tabelle für den CSV-Export: Monate mit Einnahmen, Ausgaben, Sparen, Saldo
   * und Sparquote,
   * darunter die Kategorien mit Monatswerten, Summe, Durchschnitt und Vorjahr.
   * Kategorien ohne Buchungen in beiden Jahren entfallen.
   */
  yearlyCsvRows(year: number, accountId?: number): CsvCell[][] {
    const report = this.yearly(year, accountId);
    const change = (current: number, previous: number) => amount(current - previous);
    // Sparquote mit zwei Nachkommastellen und Dezimalkomma wie die Beträge (z. B. `12,50`)
    const rate = (value: number | null): CsvCell =>
      value === null ? null : amount(Math.round(value * 100));
    const totalsRow = (label: string, t: PeriodTotals): CsvCell[] => [
      label,
      amount(t.incomeCents),
      amount(t.expenseCents),
      amount(t.savingsCents),
      amount(t.balanceCents),
      rate(t.savingsRate),
    ];
    const rows: CsvCell[][] = [
      ['Monat', 'Einnahmen', 'Ausgaben', 'Sparen', 'Saldo', 'Sparquote (%)'],
      ...report.months.map((m) => totalsRow(`${MONTH_NAMES[m.month - 1]} ${year}`, m)),
      totalsRow('Summe', report),
      totalsRow(`Vorjahr ${year - 1}`, report.previous),
      [
        'Veränderung zum Vorjahr',
        change(report.incomeCents, report.previous.incomeCents),
        change(report.expenseCents, report.previous.expenseCents),
        change(report.savingsCents, report.previous.savingsCents),
        change(report.balanceCents, report.previous.balanceCents),
      ],
      [],
      [
        'Kategorie',
        'Typ',
        ...MONTH_NAMES,
        'Summe',
        `Monatsdurchschnitt (${report.monthCount} Monate)`,
        `Vorjahr ${year - 1}`,
        'Veränderung zum Vorjahr',
      ],
    ];
    for (const c of report.categories) {
      if (c.totalCents === 0 && c.previousTotalCents === 0) continue;
      rows.push([
        c.name,
        KIND_LABELS[c.kind],
        ...c.months.map(amount),
        amount(c.totalCents),
        amount(c.averageCents),
        amount(c.previousTotalCents),
        change(c.totalCents, c.previousTotalCents),
      ]);
    }
    return rows;
  }
}
