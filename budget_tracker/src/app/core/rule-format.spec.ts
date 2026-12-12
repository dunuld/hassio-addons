import {
  conditionsLabel,
  directionLabel,
  euroInputValue,
  fieldLabel,
  parseEuroInput,
  suggestPurposePattern,
} from './rule-format';

describe('rule-format', () => {
  it.each<[string, number | null | undefined]>([
    ['', null],
    ['   ', null],
    ['12', 1200],
    ['12,5', 1250],
    ['12,50 €', 1250],
    ['12.5', 1250],
    ['1.234,56', 123456],
    ['1.234', 123400],
    ['0', 0],
    ['-5', undefined],
    ['12,345', undefined],
    ['abc', undefined],
  ])('parseEuroInput(%j) = %s', (text, cents) => {
    expect(parseEuroInput(text)).toBe(cents);
  });

  it('formatiert Cent für Eingabefelder', () => {
    expect(euroInputValue(null)).toBe('');
    expect(euroInputValue(1250)).toBe('12,50');
    expect(parseEuroInput(euroInputValue(123456))).toBe(123456);
  });

  it('beschreibt Bedingungen kurz', () => {
    const none = { direction: 'any', minCents: null, maxCents: null } as const;
    expect(conditionsLabel(none)).toBe('');
    expect(conditionsLabel({ ...none, direction: 'out', maxCents: 1000 })).toMatch(
      /^Ausgang · bis 10,00\s€$/,
    );
    expect(conditionsLabel({ ...none, direction: 'in', minCents: 100000 })).toMatch(
      /^Eingang · ab 1\.000,00\s€$/,
    );
    expect(conditionsLabel({ ...none, minCents: 0, maxCents: 500 })).toMatch(/^0,00\s€ – 5,00\s€$/);
    expect(directionLabel('any')).toBe('Eingang und Ausgang');
    expect(fieldLabel('purpose')).toBe('Verwendungszweck');
    expect(fieldLabel('counterparty')).toBe('Empfänger');
    expect(fieldLabel('any')).toBe('Beides');
  });

  it('schlägt ein Muster aus dem Verwendungszweck ohne wechselnde Nummern vor', () => {
    expect(suggestPurposePattern('Kantine Abrechnung 11/2026 Ref 4711')).toBe('KANTINE ABRECHNUNG');
    expect(suggestPurposePattern('  Mitgliedsbeitrag Sportverein Musterstadt e.V. 2026')).toBe(
      'MITGLIEDSBEITRAG SPORTVEREIN MUSTERSTADT',
    );
    // Zu kurz → Anfang des Verwendungszwecks
    expect(suggestPurposePattern('RE 12345 vom 01.12.')).toBe('RE 12345 VOM 01.12.');
    expect(suggestPurposePattern('')).toBe('');
  });
});
