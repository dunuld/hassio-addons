import {
  barWidth,
  budgetPercent,
  budgetStatus,
  formatBudgetInput,
  parseBudgetInput,
  spentCents,
} from './budget';

describe('budget', () => {
  it('rechnet Ausgaben positiv und Erstattungsüberschüsse als 0', () => {
    expect(spentCents(-48000)).toBe(48000);
    expect(spentCents(0)).toBe(0);
    expect(spentCents(500)).toBe(0);
  });

  it('berechnet die Ausschöpfung in Prozent', () => {
    expect(budgetPercent(51000, 60000)).toBe(85);
    expect(budgetPercent(0, 60000)).toBe(0);
    expect(budgetPercent(100, 0)).toBe(0);
  });

  it.each([
    [0, 'ok'],
    [79.9, 'ok'],
    [80, 'warning'],
    [100, 'warning'],
    [100.1, 'over'],
    [250, 'over'],
  ])('Ampel bei %d %% = %s', (percent, status) => {
    expect(budgetStatus(percent)).toBe(status);
  });

  it('begrenzt die Balkenbreite auf 0–100 %', () => {
    expect(barWidth(42)).toBe(42);
    expect(barWidth(180)).toBe(100);
    expect(barWidth(-5)).toBe(0);
  });

  it.each([
    ['600', 60000],
    [' 600 € ', 60000],
    ['600,5', 60050],
    ['600,55', 60055],
    ['1.200', 120000],
    ['1.200,99', 120099],
    ['', null],
    ['0', null],
    ['0,00', null],
    ['-5', undefined],
    ['abc', undefined],
    ['12,345', undefined],
    ['1.20', undefined],
  ])('liest „%s“ als %o', (text, cents) => {
    expect(parseBudgetInput(text)).toBe(cents);
  });

  it('formatiert Budgets für das Eingabefeld', () => {
    expect(formatBudgetInput(null)).toBe('');
    expect(formatBudgetInput(60000)).toBe('600');
    expect(formatBudgetInput(60050)).toBe('600,50');
    expect(formatBudgetInput(120000)).toBe('1200');
  });
});
