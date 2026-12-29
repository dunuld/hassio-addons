import {
  dayTypeLabel,
  formatDate,
  formatDateLong,
  formatDays,
  formatMonth,
  parseDays,
  parseHours,
  formatMonthDay,
  parseMonthDay,
} from './format';

describe('format', () => {
  it('beschriftet Tagesarten mit Umfang', () => {
    expect(dayTypeLabel('vacation')).toBe('Urlaub');
    expect(dayTypeLabel('vacation', true)).toBe('½ Urlaub');
    expect(dayTypeLabel('flex', true)).toBe('½ Gleittag');
  });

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

describe('Tag und Monat', () => {
  it('liest und formatiert jährliche Verfallstage', () => {
    expect(formatMonthDay('03-31')).toBe('31.03.');
    expect(parseMonthDay('31.03.')).toBe('03-31');
    expect(parseMonthDay(' 1.4 ')).toBe('04-01');
    expect(parseMonthDay(' ')).toBeNull();
    for (const value of ['29.02.', '31.04.', '1.13.', '0.1.', 'März'])
      expect(parseMonthDay(value)).toBeUndefined();
  });
});
