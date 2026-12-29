/**
 * Budgets je Kategorie (#64): Ausschöpfung und Ampelfarbe der Fortschrittsbalken sowie Ein- und
 * Ausgabe des Budgets als Euro-Betrag.
 */

/** Ab diesem Anteil des Budgets (in Prozent) wird der Balken orange. */
export const BUDGET_WARNING_PERCENT = 80;

/** `ok` = grün (< 80 %), `warning` = orange (80–100 %), `over` = rot (über 100 %) */
export type BudgetStatus = 'ok' | 'warning' | 'over';

/** Ausgegeben in Cent (positiv) aus der Summe einer Ausgabenkategorie; Erstattungsüberschuss = 0. */
export function spentCents(totalCents: number): number {
  return Math.max(0, -totalCents);
}

/** Ausschöpfung in Prozent (ungerundet), z. B. `85` für 510 € von 600 €. */
export function budgetPercent(spent: number, budget: number): number {
  return budget > 0 ? (spent / budget) * 100 : 0;
}

/** Ampel: grün unter 80 %, orange ab 80 %, rot über 100 %. */
export function budgetStatus(percent: number): BudgetStatus {
  if (percent > 100) return 'over';
  if (percent >= BUDGET_WARNING_PERCENT) return 'warning';
  return 'ok';
}

/** Breite des Balkens in Prozent (höchstens 100). */
export function barWidth(percent: number): number {
  return Math.min(100, Math.max(0, percent));
}

/**
 * Liest ein Budget aus einem Eingabefeld: `600`, `600,50`, `1.200` oder `1.200,00` (Euro).
 * Leer oder 0 → `null` (kein Budget); ungültig → `undefined`.
 */
export function parseBudgetInput(text: string): number | null | undefined {
  const value = text.replace(/\s|€/g, '');
  if (!value) return null;
  if (!/^(\d{1,3}(\.\d{3})+|\d+)(,\d{1,2})?$/.test(value)) return undefined;
  const cents = Math.round(Number(value.replace(/\./g, '').replace(',', '.')) * 100);
  return cents === 0 ? null : cents;
}

/** Budget für ein Eingabefeld: `600` bzw. `600,50`; ohne Budget leer. */
export function formatBudgetInput(cents: number | null): string {
  if (cents === null) return '';
  return new Intl.NumberFormat('de-DE', {
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
    useGrouping: false,
  }).format(cents / 100);
}
