import type { DatabaseSync } from 'node:sqlite';
import type {
  CategorySource,
  RuleConditions,
  RuleDirection,
  RuleField,
  RuleMatchType,
} from '../../../shared/api-types.js';
import { transaction } from '../db/database.js';
import { defaultKindFor } from '../db/seed.js';
import type { ParsedTransaction } from '../parsing/bank-parser.js';

export interface CategoryAssignment {
  categoryId: number | null;
  source: CategorySource;
  ruleId: number | null;
}

export type MatchInput = Pick<ParsedTransaction, 'counterparty' | 'purpose' | 'amountCents'>;
type RuleInput = Pick<MatchInput, 'counterparty' | 'purpose'>;

/** Was eine Regel prüft: Textmuster und Bedingungen (ohne Kategorie und Priorität). */
export interface RuleDefinition extends RuleConditions {
  field: RuleField;
  matchType: RuleMatchType;
  pattern: string;
}

/** Regel mit Kategorie und Reihenfolge, wie sie geprüft wird. */
export interface RuleSpec extends RuleDefinition {
  id: number;
  categoryId: number;
  priority: number;
}

export interface CompiledRule extends RuleSpec {
  matches: (tx: MatchInput) => boolean;
}

/** Spalten der Tabelle `rules`, die {@link ruleSpecFromRow} braucht. */
export const RULE_COLUMNS =
  'id, category_id, field, match_type, pattern, priority, direction, min_cents, max_cents';

/** Flags für Regex-Regeln – Validierung (Routen) und Auswertung müssen identisch sein. */
const REGEX_FLAGS = 'iu';

/** Kompiliert ein Regex-Regelmuster; `null`, wenn es ungültig ist. */
export function compileRuleRegex(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern, REGEX_FLAGS);
  } catch {
    return null;
  }
}

const nullableInt = (value: unknown): number | null =>
  value === null || value === undefined ? null : Number(value);

/** Zeile der Tabelle `rules` (Spalten siehe {@link RULE_COLUMNS}) als {@link RuleSpec}. */
export function ruleSpecFromRow(row: Record<string, unknown>): RuleSpec {
  return {
    id: Number(row['id']),
    categoryId: Number(row['category_id']),
    field: String(row['field']) as RuleField,
    matchType: String(row['match_type']) as RuleMatchType,
    pattern: String(row['pattern']),
    priority: Number(row['priority']),
    direction: String(row['direction'] ?? 'any') as RuleDirection,
    minCents: nullableInt(row['min_cents']),
    maxCents: nullableInt(row['max_cents']),
  };
}

/**
 * Prüft Richtung und Betragsbereich. Der Bereich gilt für den Betrag ohne Vorzeichen, die
 * Richtung über das Vorzeichen: `in` = Gutschrift (> 0), `out` = Abbuchung (< 0).
 */
export function matchesConditions(conditions: RuleConditions, amountCents: number): boolean {
  if (conditions.direction === 'in' && !(amountCents > 0)) return false;
  if (conditions.direction === 'out' && !(amountCents < 0)) return false;
  const abs = Math.abs(amountCents);
  if (conditions.minCents !== null && abs < conditions.minCents) return false;
  if (conditions.maxCents !== null && abs > conditions.maxCents) return false;
  return true;
}

function textTest(rule: RuleDefinition): (text: string) => boolean {
  if (rule.matchType === 'contains') {
    const needle = rule.pattern.toUpperCase();
    return (text) => text.toUpperCase().includes(needle);
  }
  // Muster NICHT in Großbuchstaben wandeln: aus \b würde \B, aus \d würde \D.
  const re = compileRuleRegex(rule.pattern);
  return re ? (text) => re.test(text) : () => false; // ungültige Regex → nie Treffer
}

export function compileRule(rule: RuleSpec): CompiledRule {
  const test = textTest(rule);
  return {
    ...rule,
    matches: (tx) => {
      if (!matchesConditions(rule, tx.amountCents)) return false;
      const text = fieldText(rule.field, tx);
      return !!text && test(text);
    },
  };
}

/** Alle Regeln in Prüfreihenfolge (Priorität aufsteigend, dann ID). */
export function loadRules(db: DatabaseSync): CompiledRule[] {
  return db
    .prepare(`SELECT ${RULE_COLUMNS} FROM rules ORDER BY priority, id`)
    .all()
    .map((row) => compileRule(ruleSpecFromRow(row)));
}

/** true, wenn `a` in der Prüfreihenfolge vor `b` steht (Priorität, bei Gleichstand die ID). */
export const checkedBefore = (
  a: Pick<RuleSpec, 'priority' | 'id'>,
  b: Pick<RuleSpec, 'priority' | 'id'>,
): boolean => a.priority < b.priority || (a.priority === b.priority && a.id < b.id);

/**
 * true, wenn `earlier` jede Buchung trifft, die `rule` trifft – steht `earlier` in der
 * Prüfreihenfolge vorn, kann `rule` dann nie greifen. Bewusst konservativ: Regex-Muster werden
 * nicht verglichen; erkannt wird „enthält“ in „enthält“ mit gleichem oder umfassenderem Feld und
 * mindestens so weiten Bedingungen.
 */
export function covers(earlier: RuleDefinition, rule: RuleDefinition): boolean {
  if (earlier.matchType !== 'contains' || rule.matchType !== 'contains') return false;
  // „Beides“ prüft „Empfänger Verwendungszweck“ – enthält damit jeden Text der Einzelfelder.
  if (earlier.field !== 'any' && earlier.field !== rule.field) return false;
  if (!rule.pattern.toUpperCase().includes(earlier.pattern.toUpperCase())) return false;
  if (earlier.direction !== 'any' && earlier.direction !== rule.direction) return false;
  if (earlier.minCents !== null && (rule.minCents ?? 0) < earlier.minCents) return false;
  if (earlier.maxCents !== null && (rule.maxCents === null || rule.maxCents > earlier.maxCents))
    return false;
  return true;
}

function fieldText(field: RuleField, tx: RuleInput): string {
  switch (field) {
    case 'counterparty':
      return tx.counterparty;
    case 'purpose':
      return tx.purpose;
    case 'any':
      return `${tx.counterparty} ${tx.purpose}`;
  }
}

/**
 * Wendet die konfigurierten Regeln auf eine Buchung an.
 * Regeln werden nach Priorität (aufsteigend) geprüft; erste passende Regel gewinnt.
 * Ohne Treffer wird die Fallback-Kategorie passend zum Vorzeichen verwendet: Gutschriften landen
 * in „Sonstige Einnahmen“, Abbuchungen in „Sonstiges“. Erstattungen, die per Regel einer
 * Ausgabenkategorie zugeordnet sind, mindern dagegen bewusst deren Ausgaben.
 */
export class Categorizer {
  constructor(private readonly db: DatabaseSync) {}

  apply(tx: MatchInput): CategoryAssignment {
    return this.matcher()(tx);
  }

  /**
   * Lädt und kompiliert die Regeln einmal und liefert eine Zuordnungsfunktion.
   * Für Massenverarbeitung (reapply), damit Regeln nicht je Buchung neu gelesen werden.
   */
  matcher(): (tx: MatchInput) => CategoryAssignment {
    const rules = loadRules(this.db);
    const defaults = new Map(
      this.db
        .prepare('SELECT kind, id FROM categories WHERE is_default = 1')
        .all()
        .map((row) => [String(row['kind']), Number(row['id'])]),
    );
    const expenseDefault = defaults.get('expense') ?? null;
    const incomeDefault = defaults.get('income') ?? expenseDefault;

    return (tx) => {
      for (const rule of rules) {
        if (rule.matches(tx))
          return { categoryId: rule.categoryId, source: 'rule', ruleId: rule.id };
      }
      const categoryId =
        defaultKindFor(tx.amountCents) === 'income' ? incomeDefault : expenseDefault;
      return { categoryId, source: 'default', ruleId: null };
    };
  }

  /**
   * Wendet Regeln auf alle nicht manuell zugeordneten und nicht als Umbuchung erkannten
   * Buchungen an (Umbuchungen prüft `TransferDetector`).
   * Gibt die Anzahl der tatsächlich geänderten Buchungen zurück.
   */
  reapply(): number {
    return transaction(this.db, () => {
      const match = this.matcher();
      const rows = this.db
        .prepare(
          `SELECT id, counterparty, purpose, amount_cents, category_id, category_source, rule_id
           FROM transactions WHERE category_source NOT IN ('manual', 'transfer')`,
        )
        .all() as {
        id: number;
        counterparty: string;
        purpose: string;
        amount_cents: number;
        category_id: number | null;
        category_source: CategorySource;
        rule_id: number | null;
      }[];

      const update = this.db.prepare(
        'UPDATE transactions SET category_id = ?, category_source = ?, rule_id = ? WHERE id = ?',
      );

      let count = 0;
      for (const row of rows) {
        const a = match({ ...row, amountCents: Number(row.amount_cents) });
        if (
          a.categoryId === row.category_id &&
          a.source === row.category_source &&
          a.ruleId === row.rule_id
        )
          continue;
        update.run(a.categoryId, a.source, a.ruleId, row.id);
        count++;
      }
      return count;
    });
  }

  /**
   * Erstellt eine neue Regel aus einer Buchung und einer Zielkategorie.
   * Ohne `options` passt die Regel auf den Empfänger (counterparty) mit contains-Match; ohne
   * `options.pattern` wird der Text des gewählten Feldes der Buchung als Muster verwendet.
   * `options` muss bereits validiert sein (siehe `ruleFromInput` in routes/rules.ts).
   */
  createRuleFromTransaction(
    tx: RuleInput,
    categoryId: number,
    options: Partial<RuleDefinition & { priority: number }> = {},
  ): number {
    const field = options.field ?? 'counterparty';
    const pattern = options.pattern?.trim() || defaultRulePattern(tx, field);
    const { lastInsertRowid } = this.db
      .prepare(
        `INSERT INTO rules (category_id, field, match_type, pattern, priority, direction, min_cents, max_cents)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        categoryId,
        field,
        options.matchType ?? 'contains',
        pattern,
        options.priority ?? 100,
        options.direction ?? 'any',
        options.minCents ?? null,
        options.maxCents ?? null,
      );
    return Number(lastInsertRowid);
  }
}

/** Standardmuster einer Regel aus einer Buchung: Text des Feldes in Großbuchstaben. */
export function defaultRulePattern(tx: RuleInput, field: RuleField): string {
  return fieldText(field, tx).trim().toUpperCase();
}
