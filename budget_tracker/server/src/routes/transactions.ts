import { Router, type Request } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { Rule, TransactionPatch, TransactionPatchResult } from '../../../shared/api-types.js';
import { Categorizer, defaultRulePattern } from '../categorization/categorizer.js';
import { accountScope } from '../accounts.js';
import { amount, attachment, csvDate, toCsv, type CsvCell } from '../csv.js';
import { accountIdParam, badRequest, intParam, notFound, parseId } from '../http-error.js';
import { monthStart, nextMonthStart } from '../month.js';
import { toTransaction } from '../transaction-dto.js';
import { ruleFromInput, RULE_DEFAULTS, toRule, trimmed } from './rules.js';

const TX_SELECT = `SELECT t.*, s.account_id FROM transactions t
                     JOIN statements s ON s.id = t.statement_id`;

const KIND_LABELS: Record<string, string> = {
  expense: 'Ausgabe',
  income: 'Einnahme',
  transfer: 'Umbuchung',
};

/**
 * Filter der Transaktionsliste aus den Query-Parametern: Konto, Monat (`year` + `month`) oder
 * ganzes Jahr (nur `year`), Kategorie und Freitext in Empfänger/Verwendungszweck.
 */
function transactionFilter(req: Request): {
  where: string;
  params: (string | number)[];
  /** Zeitraum für den Dateinamen, z. B. `-2026-03` */
  fileSuffix: string;
} {
  // Query-Werte kommen als Strings – vor dem Rechnen in Zahlen wandeln
  // (sonst wird aus "3" + 1 der String "31").
  const year = intParam(req.query['year'], 'year', 1990, 2200);
  const month = intParam(req.query['month'], 'month', 1, 12);
  const categoryId = intParam(req.query['categoryId'], 'categoryId', 1, Number.MAX_SAFE_INTEGER);
  const accountId = accountIdParam(req.query['accountId']);
  const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';

  const scope = accountScope(accountId);
  const conditions: string[] = [scope.sql];
  const params: (string | number)[] = [...scope.params];
  let fileSuffix = '';

  if (year !== undefined) {
    conditions.push('t.booking_date >= ? AND t.booking_date < ?');
    if (month !== undefined) {
      params.push(monthStart(year, month), nextMonthStart(year, month));
      fileSuffix = `-${year}-${String(month).padStart(2, '0')}`;
    } else {
      params.push(monthStart(year, 1), monthStart(year + 1, 1));
      fileSuffix = `-${year}`;
    }
  }
  if (categoryId !== undefined) {
    conditions.push('t.category_id = ?');
    params.push(categoryId);
  }
  if (q) {
    // % und _ wörtlich suchen
    conditions.push("(t.counterparty LIKE ? ESCAPE '\\' OR t.purpose LIKE ? ESCAPE '\\')");
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    params.push(like, like);
  }
  return { where: conditions.join(' AND '), params, fileSuffix };
}

export function transactionsRouter(db: DatabaseSync): Router {
  const router = Router();
  const categorizer = new Categorizer(db);

  router.get('/', (req, res) => {
    const { where, params } = transactionFilter(req);
    const rows = db
      .prepare(`${TX_SELECT} WHERE ${where} ORDER BY t.booking_date, t.id`)
      .all(...params);
    res.json(rows.map(toTransaction));
  });

  /** Dieselbe (gefilterte) Liste als CSV für Excel. */
  router.get('/csv', (req, res) => {
    const { where, params, fileSuffix } = transactionFilter(req);
    const rows = db
      .prepare(
        `SELECT t.*, a.name AS account_name, a.iban, c.name AS category_name, c.kind AS category_kind
           FROM transactions t
           JOIN statements s ON s.id = t.statement_id
           JOIN accounts a ON a.id = s.account_id
           LEFT JOIN categories c ON c.id = t.category_id
          WHERE ${where}
          ORDER BY t.booking_date, t.id`,
      )
      .all(...params);
    const csv: CsvCell[][] = [
      [
        'Buchungsdatum',
        'Valuta',
        'Konto',
        'IBAN',
        'Art',
        'Empfänger',
        'Verwendungszweck',
        'Betrag',
        'Kategorie',
        'Kategorietyp',
      ],
      ...rows.map((row) => [
        csvDate(String(row['booking_date'])),
        csvDate(String(row['value_date'])),
        String(row['account_name']),
        String(row['iban']),
        String(row['type']),
        String(row['counterparty']),
        String(row['purpose']),
        amount(Number(row['amount_cents'])),
        row['category_name'] !== null ? String(row['category_name']) : '',
        row['category_kind'] !== null ? KIND_LABELS[String(row['category_kind'])]! : '',
      ]),
    ];
    res
      .type('text/csv; charset=utf-8')
      .setHeader('Content-Disposition', attachment(`haushaltsbuch-buchungen${fileSuffix}.csv`))
      .send(toCsv(csv));
  });

  router.patch('/:id', (req, res) => {
    const id = parseId(req.params['id']);
    const input = (req.body ?? {}) as Partial<TransactionPatch>;
    const categoryId = Number(input.categoryId);
    if (!Number.isSafeInteger(categoryId) || categoryId <= 0)
      throw badRequest('categoryId ist erforderlich');

    const txRow = db.prepare(`${TX_SELECT} WHERE t.id = ?`).get(id);
    if (!txRow) throw notFound('Transaktion nicht gefunden');
    if (!db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId)) {
      throw notFound('Kategorie nicht gefunden');
    }
    const tx = toTransaction(txRow);
    // Regel vor der Änderung prüfen, damit ein ungültiger Entwurf nichts zuordnet.
    let rule: Omit<Rule, 'id'> | undefined;
    if (input.createRule) {
      const options = input.rule ?? {};
      const field = options.field ?? 'counterparty';
      // Ohne eigenes Muster: Text des gewählten Feldes der Buchung
      const pattern = trimmed(options.pattern) || defaultRulePattern(tx, field);
      if (!pattern) {
        throw badRequest(
          field === 'purpose'
            ? 'Für Buchungen ohne Verwendungszweck kann keine Regel angelegt werden'
            : 'Für Buchungen ohne Empfänger kann keine Regel angelegt werden',
        );
      }
      rule = ruleFromInput(db, { ...options, categoryId, field, pattern }, RULE_DEFAULTS);
    }

    db.prepare(
      "UPDATE transactions SET category_id = ?, category_source = 'manual', rule_id = NULL WHERE id = ?",
    ).run(categoryId, id);

    const result: TransactionPatchResult = {
      transaction: toTransaction(db.prepare(`${TX_SELECT} WHERE t.id = ?`).get(id)!),
    };
    if (rule) {
      const ruleId = categorizer.createRuleFromTransaction(tx, categoryId, rule);
      result.rule = toRule(db.prepare('SELECT * FROM rules WHERE id = ?').get(ruleId)!);
    }
    res.json(result);
  });

  return router;
}
