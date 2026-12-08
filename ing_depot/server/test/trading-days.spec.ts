import { describe, expect, it } from 'vitest';
import { easterSunday, isTradingDay, tradingDaysBetween } from '../src/trading-days.js';

describe('Börsentage', () => {
  it('berechnet Ostersonntag', () => {
    expect(easterSunday(2024)).toBe('2024-03-31');
    expect(easterSunday(2025)).toBe('2025-04-20');
    expect(easterSunday(2026)).toBe('2026-04-05');
  });

  it('kennt Wochenenden und Handelsfeiertage', () => {
    expect(isTradingDay('2026-12-07')).toBe(true); // Montag
    expect(isTradingDay('2026-12-05')).toBe(false); // Samstag
    expect(isTradingDay('2026-12-06')).toBe(false); // Sonntag
    expect(isTradingDay('2026-04-03')).toBe(false); // Karfreitag
    expect(isTradingDay('2026-04-06')).toBe(false); // Ostermontag
    expect(isTradingDay('2026-05-01')).toBe(false);
    expect(isTradingDay('2026-12-24')).toBe(false);
    expect(isTradingDay('2026-12-31')).toBe(false);
    expect(isTradingDay('2027-01-01')).toBe(false);
    expect(isTradingDay('2026-12-30')).toBe(true);
  });

  it('zählt die Börsentage nach dem Kursdatum bis zum Stichtag', () => {
    expect(tradingDaysBetween('2026-12-08', '2026-12-08')).toBe(0);
    // Freitag → Montag: ein Börsentag
    expect(tradingDaysBetween('2026-12-04', '2026-12-07')).toBe(1);
    expect(tradingDaysBetween('2026-12-01', '2026-12-08')).toBe(5);
    // Über Weihnachten und Neujahr: 28., 29., 30.12. und 04.01.
    expect(tradingDaysBetween('2026-12-23', '2027-01-04')).toBe(4);
    expect(tradingDaysBetween('2026-12-08', '2026-12-01')).toBe(0);
  });
});
