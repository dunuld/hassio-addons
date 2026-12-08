import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type {
  ReapplyResult,
  Rule,
  RuleDirection,
  RuleField,
  RuleInput,
  RuleMatchType,
  RulePreview,
  RulePreviewRequest,
} from '../../../shared/api-types.js';
import { Categorizer, compileRuleRegex, ruleSpecFromRow } from '../categorization/categorizer.js';
import { RuleAnalyzer } from '../categorization/rule-analysis.js';
import { TransferDetector } from '../categorization/transfers.js';
import { badRequest, notFound, parseId } from '../http-error.js';
import { toTransaction } from '../transaction-dto.js';

const FIELDS: readonly RuleField[] = ['counterparty', 'purpose', 'any'];
const MATCH_TYPES: readonly RuleMatchType[] = ['contains', 'regex'];
const DIRECTIONS: readonly RuleDirection[] = ['any', 'in', 'out'];

export function toRule(row: Record<string, unknown>): Rule {
  return ruleSpecFromRow(row);
}

/** Betragsgrenze: `null` = keine Grenze, sonst Cent ohne Vorzeichen (Ganzzahl ≥ 0). */
const isAmountLimit = (value: unknown): value is number | null =>
  value === null || (Number.isSafeInteger(value) && (value as number) >= 0);

/** Vollständige, validierte Regel (Pflichtfelder bereits mit Standardwerten ergänzt). */
function validate(db: DatabaseSync, rule: Omit<Rule, 'id'>): void {
  if (!rule.pattern) throw badRequest('Muster ist erforderlich');
  if (!FIELDS.includes(rule.field))
    throw badRequest('Ungültiges Feld (counterparty, purpose, any)');
  if (!MATCH_TYPES.includes(rule.matchType))
    throw badRequest('Ungültiger Vergleich (contains, regex)');
  if (!Number.isSafeInteger(rule.priority)) throw badRequest('Priorität muss eine Ganzzahl sein');
  if (rule.matchType === 'regex' && !compileRuleRegex(rule.pattern))
    throw badRequest('Ungültiges Regex-Muster');
  if (!DIRECTIONS.includes(rule.direction)) throw badRequest('Ungültige Richtung (any, in, out)');
  if (!isAmountLimit(rule.minCents) || !isAmountLimit(rule.maxCents))
    throw badRequest('Betragsgrenzen müssen ganze Cent-Beträge ≥ 0 sein');
  if (rule.minCents !== null && rule.maxCents !== null && rule.minCents > rule.maxCents)
    throw badRequest('Betrag „von“ darf nicht größer als „bis“ sein');
  if (!Number.isSafeInteger(rule.categoryId) || rule.categoryId <= 0)
    throw badRequest('Kategorie ist erforderlich');
  if (!db.prepare('SELECT id FROM categories WHERE id = ?').get(rule.categoryId)) {
    throw notFound('Kategorie nicht gefunden');
  }
}

export const trimmed = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** Standardwerte einer neuen Regel (ohne Kategorie und Muster). */
export const RULE_DEFAULTS: Omit<Rule, 'id' | 'categoryId' | 'pattern'> = {
  field: 'any',
  matchType: 'contains',
  priority: 100,
  direction: 'any',
  minCents: null,
  maxCents: null,
};

/**
 * Ergänzt eine (teilweise) Eingabe um die Werte von `base` – Standardwerte bei neuen Regeln,
 * die gespeicherte Regel beim Ändern – und validiert das Ergebnis (400/404 bei Fehlern).
 */
export function ruleFromInput(
  db: DatabaseSync,
  input: Partial<RuleInput>,
  base: Omit<Rule, 'id' | 'categoryId' | 'pattern'> & { categoryId?: number; pattern?: string },
): Omit<Rule, 'id'> {
  const rule: Omit<Rule, 'id'> = {
    categoryId:
      input.categoryId !== undefined ? Number(input.categoryId) : (base.categoryId ?? NaN),
    field: input.field ?? base.field,
    matchType: input.matchType ?? base.matchType,
    pattern: input.pattern !== undefined ? trimmed(input.pattern) : (base.pattern ?? ''),
    priority: input.priority ?? base.priority,
    direction: input.direction ?? base.direction,
    minCents: input.minCents !== undefined ? input.minCents : base.minCents,
    maxCents: input.maxCents !== undefined ? input.maxCents : base.maxCents,
  };
  validate(db, rule);
  return rule;
}

export function rulesRouter(db: DatabaseSync): Router {
  const router = Router();
  const categorizer = new Categorizer(db);
  const transfers = new TransferDetector(db);
  const analyzer = new RuleAnalyzer(db);
  const byId = (id: number) => db.prepare('SELECT * FROM rules WHERE id = ?').get(id);

  router.get('/', (_req, res) => {
    res.json(db.prepare('SELECT * FROM rules ORDER BY priority, id').all().map(toRule));
  });

  router.post('/', (req, res) => {
    const rule = ruleFromInput(db, (req.body ?? {}) as Partial<RuleInput>, RULE_DEFAULTS);
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO rules (category_id, field, match_type, pattern, priority, direction, min_cents, max_cents)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        rule.categoryId,
        rule.field,
        rule.matchType,
        rule.pattern,
        rule.priority,
        rule.direction,
        rule.minCents,
        rule.maxCents,
      );
    res.status(201).json(toRule(byId(Number(lastInsertRowid))!));
  });

  router.post('/reapply', (_req, res) => {
    const result: ReapplyResult = { updated: categorizer.reapply() + transfers.detect() };
    res.json(result);
  });

  /** Wirkung aller Regeln auf die vorhandenen Buchungen (Hinweis auf Regeln, die nie greifen). */
  router.get('/analysis', (_req, res) => {
    res.json(analyzer.analyze());
  });

  /** Regelentwurf probeweise anwenden, ohne etwas zu speichern. */
  router.post('/preview', (req, res) => {
    const input = (req.body ?? {}) as Partial<RulePreviewRequest>;
    let base = RULE_DEFAULTS;
    let id: number | undefined;
    if (input.ruleId !== undefined) {
      id = parseId(input.ruleId);
      const row = byId(id);
      if (!row) throw notFound('Regel nicht gefunden');
      base = toRule(row);
    }
    const rule = ruleFromInput(db, input, base);
    const { rows, ...counts } = analyzer.preview({ ...rule, id });
    const preview: RulePreview = { ...counts, transactions: rows.map(toTransaction) };
    res.json(preview);
  });

  router.get('/:id', (req, res) => {
    const row = byId(parseId(req.params['id']));
    if (!row) throw notFound('Regel nicht gefunden');
    res.json(toRule(row));
  });

  router.patch('/:id', (req, res) => {
    const id = parseId(req.params['id']);
    const input = (req.body ?? {}) as Partial<RuleInput>;
    const row = byId(id);
    if (!row) throw notFound('Regel nicht gefunden');

    const rule = ruleFromInput(db, input, toRule(row));
    db.prepare(
      `UPDATE rules SET category_id = ?, field = ?, match_type = ?, pattern = ?, priority = ?,
                        direction = ?, min_cents = ?, max_cents = ?
        WHERE id = ?`,
    ).run(
      rule.categoryId,
      rule.field,
      rule.matchType,
      rule.pattern,
      rule.priority,
      rule.direction,
      rule.minCents,
      rule.maxCents,
      id,
    );
    res.json(toRule(byId(id)!));
  });

  router.delete('/:id', (req, res) => {
    const id = parseId(req.params['id']);
    if (!byId(id)) throw notFound('Regel nicht gefunden');
    db.prepare('DELETE FROM rules WHERE id = ?').run(id);
    res.status(204).end();
  });

  return router;
}
