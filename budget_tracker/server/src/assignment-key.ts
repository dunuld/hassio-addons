import { createHash } from 'node:crypto';
import type { CategorySource } from '../../shared/api-types.js';
import type { Database } from './db/database.js';

/**
 * Stabiler Schlüssel einer Buchung für manuelle Zuordnungen in Datensicherungen.
 * Er hängt nur von Inhalten des Kontoauszugs ab (nicht von Datenbank-IDs) und überlebt daher
 * das Löschen der Datenbank und einen Neuimport der Auszüge.
 */
export interface AssignmentKeyParts {
  iban: string;
  bookingDate: string;
  amountCents: number;
  counterparty: string;
  purposeHash: string;
  /** Laufende Nummer gleicher Buchungen (gleiche übrige Teile) je Konto, 0-basiert */
  occurrence: number;
}

/** Leerraum zusammenfassen und Groß-/Kleinschreibung ignorieren. */
const normalizeText = (text: string): string => text.replace(/\s+/g, ' ').trim().toUpperCase();

/** IBAN ohne Leerzeichen in Großbuchstaben. */
export const normalizeIban = (iban: string): string => iban.replace(/\s+/g, '').toUpperCase();

/** SHA-256 (hex, 16 Zeichen) des normalisierten Verwendungszwecks. */
export function purposeHash(purpose: string): string {
  return createHash('sha256').update(normalizeText(purpose)).digest('hex').slice(0, 16);
}

export function assignmentKey(parts: AssignmentKeyParts): string {
  return JSON.stringify([
    normalizeIban(parts.iban),
    parts.bookingDate,
    parts.amountCents,
    normalizeText(parts.counterparty),
    parts.purposeHash.toLowerCase(),
    parts.occurrence,
  ]);
}

export interface KeyedTransaction extends AssignmentKeyParts {
  id: number;
  key: string;
  categoryId: number | null;
  categorySource: CategorySource;
}

/**
 * Liefert alle Buchungen (optional nur eines Kontos) mit ihrem stabilen Schlüssel.
 * Gleiche Buchungen eines Kontos werden in Importreihenfolge durchnummeriert.
 */
export function keyedTransactions(db: Database, accountId?: number): KeyedTransaction[] {
  const rows = db
    .prepare(
      `SELECT t.id, a.iban, t.booking_date, t.amount_cents, t.counterparty, t.purpose,
              t.category_id, t.category_source
         FROM transactions t
         JOIN statements s ON s.id = t.statement_id
         JOIN accounts a ON a.id = s.account_id
        ${accountId !== undefined ? 'WHERE a.id = ?' : ''}
        ORDER BY a.id, t.id`,
    )
    .all(...(accountId !== undefined ? [accountId] : []));

  const seen = new Map<string, number>();
  return rows.map((row) => {
    const base = {
      iban: normalizeIban(String(row['iban'])),
      bookingDate: String(row['booking_date']),
      amountCents: Number(row['amount_cents']),
      counterparty: String(row['counterparty']).trim(),
      purposeHash: purposeHash(String(row['purpose'])),
    };
    const baseKey = assignmentKey({ ...base, occurrence: 0 });
    const occurrence = seen.get(baseKey) ?? 0;
    seen.set(baseKey, occurrence + 1);
    const parts = { ...base, occurrence };
    return {
      ...parts,
      id: Number(row['id']),
      key: assignmentKey(parts),
      categoryId: row['category_id'] !== null ? Number(row['category_id']) : null,
      categorySource: String(row['category_source']) as CategorySource,
    };
  });
}
