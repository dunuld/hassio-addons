import { formatEuro } from './format';
import type { RuleConditions, RuleDirection, RuleField } from '../../../shared/api-types';

/**
 * Liest einen Euro-Betrag aus einem Eingabefeld (`12,50`, `1.234,56`, `12.5`, `12 €`) als Cent.
 * Leer → `null` (keine Grenze); ungültig oder negativ → `undefined`. Betragsgrenzen gelten ohne
 * Vorzeichen – Gutschrift oder Abbuchung legt die Richtung fest.
 */
export function parseEuroInput(text: string): number | null | undefined {
  let value = text.replace(/€/g, '').replace(/\s+/g, '');
  if (!value) return null;
  if (value.includes(',')) {
    // deutsch: Punkte sind Tausendertrenner
    value = value.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(value)) {
    value = value.replace(/\./g, ''); // „1.234“ = 1234 Euro
  }
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return undefined;
  const cents = Math.round(Number(value) * 100);
  return Number.isSafeInteger(cents) ? cents : undefined;
}

/** Cent als Wert eines Eingabefelds (`12,50`); `null` → leer. */
export function euroInputValue(cents: number | null): string {
  if (cents === null) return '';
  return (cents / 100).toFixed(2).replace('.', ',');
}

export function directionLabel(direction: RuleDirection): string {
  switch (direction) {
    case 'in':
      return 'Eingang';
    case 'out':
      return 'Ausgang';
    case 'any':
      return 'Eingang und Ausgang';
  }
}

export function fieldLabel(field: RuleField): string {
  switch (field) {
    case 'counterparty':
      return 'Empfänger';
    case 'purpose':
      return 'Verwendungszweck';
    case 'any':
      return 'Beides';
  }
}

/** Kurzbeschreibung der Bedingungen, z. B. `Ausgang · bis 10,00 €`; leer ohne Bedingungen. */
export function conditionsLabel(conditions: RuleConditions): string {
  const parts: string[] = [];
  if (conditions.direction !== 'any') parts.push(directionLabel(conditions.direction));
  const { minCents: min, maxCents: max } = conditions;
  if (min !== null && max !== null) parts.push(`${formatEuro(min)} – ${formatEuro(max)}`);
  else if (min !== null) parts.push(`ab ${formatEuro(min)}`);
  else if (max !== null) parts.push(`bis ${formatEuro(max)}`);
  return parts.join(' · ');
}

/**
 * Schlägt ein Muster aus dem Verwendungszweck vor: die ersten Wörter bis zum ersten Wort mit
 * Ziffern (Datum, Rechnungs- oder Referenznummer ändern sich meist von Buchung zu Buchung),
 * höchstens drei. Ist das zu kurz, der Anfang des Verwendungszwecks.
 */
export function suggestPurposePattern(purpose: string): string {
  const words: string[] = [];
  for (const word of purpose.trim().split(/\s+/)) {
    if (!word || /\d/.test(word) || words.length === 3) break;
    words.push(word);
  }
  const pattern = words.join(' ');
  return (pattern.length >= 3 ? pattern : purpose.trim().slice(0, 40).trim()).toUpperCase();
}
