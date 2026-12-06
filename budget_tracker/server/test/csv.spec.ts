import { describe, expect, it } from 'vitest';
import { amount, attachment, csvDate, toCsv } from '../src/csv.js';

describe('CSV für Excel', () => {
  it.each([
    [0, '0,00'],
    [5, '0,05'],
    [-5, '-0,05'],
    [123456, '1234,56'],
    [-100000000, '-1000000,00'],
  ])('schreibt %i Cent als %s', (cents, text) => {
    expect(String(amount(cents))).toBe(text);
  });

  it('beginnt mit BOM, trennt mit Semikolon und endet Zeilen mit CRLF', () => {
    expect(toCsv([['a', 1, amount(-250), null], [], ['b']])).toBe('\uFEFFa;1;-2,50;\r\n\r\nb\r\n');
  });

  it('setzt Text mit Trennzeichen, Anführungszeichen oder Zeilenumbruch in Anführungszeichen', () => {
    expect(toCsv([['x;y', 'sagt "Hallo"', 'a\nb', 'Ä ö ß']])).toBe(
      '\uFEFF"x;y";"sagt ""Hallo""";"a\nb";Ä ö ß\r\n',
    );
  });

  it.each(['=1+1', '+49 170', '-Rabatt', '@SUMME', '\tTab'])(
    'entschärft Text %j, den Excel als Formel ausführen würde',
    (text) => {
      expect(toCsv([[text]])).toBe(`\uFEFF'${text}\r\n`);
    },
  );

  it('formatiert Datum und Dateinamen', () => {
    expect(csvDate('2026-03-05')).toBe('05.03.2026');
    expect(attachment('haushaltsbuch-2026.csv')).toBe(
      'attachment; filename="haushaltsbuch-2026.csv"',
    );
    expect(attachment('ä"b.csv')).toBe('attachment; filename="__b.csv"');
  });
});
