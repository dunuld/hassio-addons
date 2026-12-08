import type { DatabaseSync } from 'node:sqlite';
import type { CategorySource, RuleStats } from '../../../shared/api-types.js';
import {
  checkedBefore,
  compileRule,
  covers,
  loadRules,
  type CompiledRule,
  type MatchInput,
  type RuleSpec,
} from './categorizer.js';

/** Maximale Zahl der Buchungen in der Vorschau einer Regel. */
export const RULE_PREVIEW_LIMIT = 100;

/** Buchung mit den Spalten `t.*` und `s.account_id`, wie sie die Routen ausgeben. */
export type TransactionRow = Record<string, unknown>;

export interface RulePreviewResult {
  matchCount: number;
  otherCategoryCount: number;
  fixedCount: number;
  shadowedCount: number;
  shadowedBy: number[];
  coveredBy: number | null;
  /** Treffer, neueste zuerst, höchstens {@link RULE_PREVIEW_LIMIT} */
  rows: TransactionRow[];
}

/** Quellen, die „Regeln neu anwenden“ nie überschreibt. */
const FIXED_SOURCES: readonly CategorySource[] = ['manual', 'transfer'];

/** Erste Regel aus `earlier` (in Prüfreihenfolge), die `rule` immer verdeckt. */
function coveringRule(earlier: readonly RuleSpec[], rule: RuleSpec): number | null {
  return earlier.find((e) => covers(e, rule))?.id ?? null;
}

function matchInput(row: TransactionRow): MatchInput {
  return {
    counterparty: String(row['counterparty']),
    purpose: String(row['purpose']),
    amountCents: Number(row['amount_cents']),
  };
}

/**
 * Wertet Regeln gegen alle importierten Buchungen aus – unabhängig davon, ob eine Buchung manuell
 * zugeordnet ist: Vorschau eines Regelentwurfs und Hinweise auf Regeln, die nie greifen.
 */
export class RuleAnalyzer {
  constructor(private readonly db: DatabaseSync) {}

  private transactions(): TransactionRow[] {
    return this.db
      .prepare(
        `SELECT t.*, s.account_id FROM transactions t
           JOIN statements s ON s.id = t.statement_id
          ORDER BY t.booking_date DESC, t.id DESC`,
      )
      .all();
  }

  /**
   * Wirkung jeder Regel: Treffer, davon tatsächlich greifende, und die Regeln mit höherer
   * Priorität, die die übrigen Treffer abfangen. Reihenfolge wie die Regelliste.
   */
  analyze(): RuleStats[] {
    const rules = loadRules(this.db);
    const stats = rules.map((rule, index) => ({
      ruleId: rule.id,
      matchCount: 0,
      effectiveCount: 0,
      coveredBy: coveringRule(rules.slice(0, index), rule),
      shadows: new Set<number>(),
    }));

    for (const row of this.transactions()) {
      const tx = matchInput(row);
      let winner: CompiledRule | undefined;
      rules.forEach((rule, index) => {
        if (!rule.matches(tx)) return;
        const entry = stats[index]!;
        entry.matchCount++;
        if (winner) {
          entry.shadows.add(winner.id);
        } else {
          winner = rule;
          entry.effectiveCount++;
        }
      });
    }

    return stats.map(({ shadows, ...entry }) => ({
      ...entry,
      // Prüfreihenfolge statt Reihenfolge des Auftretens
      shadowedBy: rules.filter((rule) => shadows.has(rule.id)).map((rule) => rule.id),
    }));
  }

  /**
   * Wendet einen Regelentwurf probeweise an. Mit `draft.id` ersetzt er die gespeicherte Regel
   * (Bearbeiten); ohne ID wird er wie eine neue Regel nach allen Regeln gleicher Priorität geprüft.
   */
  preview(draft: Omit<RuleSpec, 'id'> & { id?: number }): RulePreviewResult {
    const candidate = compileRule({ ...draft, id: draft.id ?? Number.MAX_SAFE_INTEGER });
    const earlier = loadRules(this.db).filter(
      (rule) => rule.id !== candidate.id && checkedBefore(rule, candidate),
    );
    const result: RulePreviewResult = {
      matchCount: 0,
      otherCategoryCount: 0,
      fixedCount: 0,
      shadowedCount: 0,
      shadowedBy: [],
      coveredBy: coveringRule(earlier, candidate),
      rows: [],
    };
    const shadows = new Set<number>();

    for (const row of this.transactions()) {
      const tx = matchInput(row);
      if (!candidate.matches(tx)) continue;
      result.matchCount++;
      if (row['category_id'] === null || Number(row['category_id']) !== candidate.categoryId)
        result.otherCategoryCount++;
      if (FIXED_SOURCES.includes(String(row['category_source']) as CategorySource))
        result.fixedCount++;
      const shadow = earlier.find((rule) => rule.matches(tx));
      if (shadow) {
        result.shadowedCount++;
        shadows.add(shadow.id);
      }
      if (result.rows.length < RULE_PREVIEW_LIMIT) result.rows.push(row);
    }

    result.shadowedBy = earlier.filter((rule) => shadows.has(rule.id)).map((rule) => rule.id);
    return result;
  }
}
