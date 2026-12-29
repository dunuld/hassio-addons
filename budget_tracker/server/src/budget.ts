/** Höchstes Monatsbudget je Kategorie (1 Mio. €) – schützt vor Tippfehlern und Überläufen. */
export const MAX_BUDGET_CENTS = 100_000_000;

/** Monatsbudget: `null` (kein Budget) oder Ganzzahl in Cent über 0, höchstens {@link MAX_BUDGET_CENTS}. */
export function isBudget(value: unknown): value is number | null {
  return (
    value === null ||
    (typeof value === 'number' &&
      Number.isSafeInteger(value) &&
      value > 0 &&
      value <= MAX_BUDGET_CENTS)
  );
}
