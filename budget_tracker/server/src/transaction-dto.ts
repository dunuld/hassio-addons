import type { Transaction } from '../../shared/api-types.js';

/** Zeile `t.*` plus `s.account_id` (Buchung mit Konto ihres Auszugs) als DTO. */
export function toTransaction(row: Record<string, unknown>): Transaction {
  return {
    id: Number(row['id']),
    statementId: Number(row['statement_id']),
    accountId: Number(row['account_id']),
    bookingDate: String(row['booking_date']),
    valueDate: String(row['value_date']),
    type: String(row['type']),
    counterparty: String(row['counterparty']),
    purpose: String(row['purpose']),
    amountCents: Number(row['amount_cents']),
    categoryId: row['category_id'] !== null ? Number(row['category_id']) : null,
    categorySource: String(row['category_source']) as Transaction['categorySource'],
    ruleId: row['rule_id'] !== null ? Number(row['rule_id']) : null,
  };
}
