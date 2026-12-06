import { addMonths, initialYearMonth, toIsoMonth } from './month';

describe('month', () => {
  it.each([
    [{ year: 2026, month: 3 }, -1, { year: 2026, month: 2 }],
    [{ year: 2026, month: 1 }, -1, { year: 2025, month: 12 }],
    [{ year: 2025, month: 12 }, 1, { year: 2026, month: 1 }],
    [{ year: 2026, month: 2 }, -5, { year: 2025, month: 9 }],
    [{ year: 2026, month: 7 }, -19, { year: 2024, month: 12 }],
    [{ year: 2026, month: 7 }, 0, { year: 2026, month: 7 }],
  ])('addMonths(%j, %i) = %j', (start, delta, expected) => {
    expect(addMonths(start, delta)).toEqual(expected);
  });

  it.each([
    // 31. März: setMonth(-1) wäre auf den 3. März übergelaufen
    ['current', new Date(2026, 2, 31), { year: 2026, month: 3 }],
    ['previous', new Date(2026, 2, 31), { year: 2026, month: 2 }],
    ['previous', new Date(2026, 0, 1), { year: 2025, month: 12 }],
    ['current', new Date(2026, 11, 31, 23, 59), { year: 2026, month: 12 }],
  ] as const)('initialYearMonth(%s, %s)', (initialMonth, now, expected) => {
    expect(initialYearMonth(initialMonth, now)).toEqual(expected);
  });

  it('formatiert als YYYY-MM', () => {
    expect(toIsoMonth({ year: 2026, month: 3 })).toBe('2026-03');
    expect(toIsoMonth({ year: 2025, month: 12 })).toBe('2025-12');
  });
});
