import {
  formatDate,
  formatDateLong,
  formatDays,
  formatMonth,
  parseDays,
  parseHours,
} from './format';

describe('format', () => {
  it('formatiert Datumswerte deutsch', () => {
    expect(formatDate('2026-11-10')).toBe('10.11.2026');
    expect(formatDateLong('2026-11-10')).toBe('Di., 10.11.2026');
    expect(formatMonth('2026-11-10')).toBe('November 2026');
  });

  it('liest Stunden mit Komma oder Punkt', () => {
    expect(parseHours('38,5')).toBe(2310);
    expect(parseHours('7.75')).toBe(465);
    expect(parseHours(-2)).toBe(-120);
    expect(parseHours('')).toBeNull();
    expect(parseHours('abc')).toBeNull();
  });

  it('liest und formatiert Urlaubstage in halben Tagen', () => {
    expect(parseDays('27,5')).toBe(27.5);
    expect(parseDays(' 30 ')).toBe(30);
    expect(parseDays(2)).toBe(2);
    expect(parseDays('27,3')).toBeNull();
    expect(parseDays('')).toBeNull();
    expect(parseDays('x')).toBeNull();
    expect(formatDays(27.5)).toBe('27,5');
    expect(formatDays(30)).toBe('30');
  });
});
