import {
  formatDate,
  formatDateTime,
  formatNumber,
  formatPct,
  formatPrice,
  trendClass,
} from './format';

describe('Formatierung', () => {
  it('formatiert Kurse je nach Größenordnung', () => {
    expect(formatPrice(1234.5, 'EUR')).toBe('1.234,50 EUR');
    expect(formatPrice(12.3)).toBe('12,30');
    expect(formatPrice(0.12345, 'USD')).toBe('0,1235 USD');
    expect(formatPrice(null)).toBe('–');
  });

  it('formatiert Prozente, Zahlen und Daten', () => {
    expect(formatPct(1.23)).toBe('+1,2 %');
    expect(formatPct(-1.23, 2)).toBe('-1,23 %');
    expect(formatPct(0)).toBe('0,0 %');
    expect(formatPct(undefined)).toBe('–');
    expect(formatNumber(42.25, 1)).toMatch(/^42,[23]$/);
    expect(formatNumber(null)).toBe('–');
    expect(formatDate('2026-12-18')).toBe('18.12.2026');
    expect(formatDateTime(null)).toBe('–');
    expect(formatDateTime('2026-12-18T13:05:00Z')).toContain('18.12.2026');
  });

  it('liefert Trendklassen', () => {
    expect(trendClass(1)).toBe('up');
    expect(trendClass(-1)).toBe('down');
    expect(trendClass(0)).toBe('');
    expect(trendClass(null)).toBe('');
  });
});
