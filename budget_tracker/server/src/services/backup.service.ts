import type {
  Backup,
  BackupAccount,
  BackupAssignment,
  BackupCategory,
  BackupImportMode,
  BackupImportResult,
  BackupRule,
  BackupStatus,
  CategoryKind,
  RuleDirection,
  RuleField,
  RuleMatchType,
} from '../../../shared/api-types.js';
import {
  assignmentKey,
  keyedTransactions,
  normalizeIban,
  type AssignmentKeyParts,
} from '../assignment-key.js';
import { isBudget } from '../budget.js';
import { compileRuleRegex } from '../categorization/categorizer.js';
import { transaction, type Database } from '../db/database.js';
import type { DefaultCategoryKind } from '../db/seed.js';
import { badRequest } from '../http-error.js';

export const BACKUP_FORMAT = 'haushaltsbuch-datensicherung';
export const BACKUP_VERSION = 1;

const KINDS: readonly CategoryKind[] = ['expense', 'income', 'transfer', 'savings'];
const DEFAULT_KINDS: readonly DefaultCategoryKind[] = ['expense', 'income'];
const FIELDS: readonly RuleField[] = ['counterparty', 'purpose', 'any'];
const MATCH_TYPES: readonly RuleMatchType[] = ['contains', 'regex'];
const DIRECTIONS: readonly RuleDirection[] = ['any', 'in', 'out'];
const MODES: readonly BackupImportMode[] = ['merge', 'replace'];
const COLOR = /^#[0-9A-Fa-f]{6}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HASH = /^[0-9a-f]{16}$/i;

export interface BackupServiceOptions {
  /** Version des Add-ons (für `Backup.appVersion`) */
  version?: string;
  /**
   * Wendet nach dem Import Regeln und Umbuchungserkennung neu an (eigene Transaktion);
   * liefert die Zahl geänderter Buchungen. Standard: nichts tun.
   */
  reapply?: () => number;
}

// ---------------------------------------------------------------------------
// Validierung der hochgeladenen Datei
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;

const isObj = (value: unknown): value is Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function list(value: unknown, name: string): Obj[] {
  if (!Array.isArray(value))
    throw badRequest(`Datensicherung: „${name}“ fehlt oder ist keine Liste`);
  return value.map((item, index) => {
    if (!isObj(item)) throw badRequest(`Datensicherung: ${name}[${index}] ist kein Objekt`);
    return item;
  });
}

/** Liest ein Feld und prüft es; bei Fehlern 400 mit Angabe des Eintrags. */
function field<T>(item: Obj, key: string, where: string, check: (v: unknown) => v is T): T {
  const value = item[key];
  if (!check(value)) throw badRequest(`Datensicherung: ${where}.${key} ist ungültig`);
  return value;
}

const nonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const anyString = (v: unknown): v is string => typeof v === 'string';
const color = (v: unknown): v is string => typeof v === 'string' && COLOR.test(v);
const int = (v: unknown): v is number => Number.isSafeInteger(v);
const bool = (v: unknown): v is boolean => typeof v === 'boolean';
const amountLimit = (v: unknown): v is number | null => v === null || (int(v) && v >= 0);

/** Wie {@link field}, aber optional: fehlt der Schlüssel, gilt `fallback` (ältere Sicherungen). */
function optionalField<T>(
  item: Obj,
  key: string,
  where: string,
  check: (v: unknown) => v is T,
  fallback: T,
): T {
  return item[key] === undefined ? fallback : field(item, key, where, check);
}
const oneOf =
  <T extends string>(values: readonly T[]) =>
  (v: unknown): v is T =>
    values.includes(v as T);

/** Prüft Aufbau und Inhalte einer Datensicherung; wirft 400 mit verständlicher Meldung. */
export function parseBackup(input: unknown): Backup {
  if (!isObj(input) || input['format'] !== BACKUP_FORMAT) {
    throw badRequest('Die Datei ist keine Datensicherung des Haushaltsbuchs.', 'INVALID_BACKUP');
  }
  if (input['version'] !== BACKUP_VERSION) {
    throw badRequest(
      `Nicht unterstützte Version der Datensicherung (${String(input['version'])}).`,
      'INVALID_BACKUP',
    );
  }

  const categories: BackupCategory[] = list(input['categories'], 'categories').map((c, i) => {
    const where = `categories[${i}]`;
    return {
      name: field(c, 'name', where, nonEmptyString).trim(),
      color: field(c, 'color', where, color),
      kind: field(c, 'kind', where, oneOf(KINDS)),
      sort: field(c, 'sort', where, int),
      isDefault: field(c, 'isDefault', where, bool),
      // Budgets gibt es erst seit 1.9.0 – fehlt das Feld, bleibt ein vorhandenes Budget erhalten.
      budgetCents: optionalField<number | null | undefined>(
        c,
        'budgetCents',
        where,
        isBudget,
        undefined,
      ),
    };
  });
  // Umbuchungen und Sparen haben keine Fallback-Kategorie (siehe ensureDefaultCategories) →
  // normal importieren.
  for (const category of categories) {
    if (category.isDefault && !DEFAULT_KINDS.includes(category.kind as DefaultCategoryKind))
      category.isDefault = false;
  }
  const names = new Set<string>();
  for (const category of categories) {
    const lower = category.name.toLowerCase();
    if (names.has(lower)) {
      throw badRequest(`Datensicherung: Kategorie „${category.name}“ ist doppelt enthalten`);
    }
    names.add(lower);
  }
  // Je Typ höchstens eine Standardkategorie; fehlt eine, bleibt die vorhandene unverändert.
  for (const kind of DEFAULT_KINDS) {
    if (categories.filter((c) => c.isDefault && c.kind === kind).length > 1) {
      throw badRequest(`Datensicherung: mehr als eine Standardkategorie vom Typ „${kind}“`);
    }
  }

  const rules: BackupRule[] = list(input['rules'], 'rules').map((r, i) => {
    const where = `rules[${i}]`;
    const rule: BackupRule = {
      category: field(r, 'category', where, nonEmptyString).trim(),
      field: field(r, 'field', where, oneOf(FIELDS)),
      matchType: field(r, 'matchType', where, oneOf(MATCH_TYPES)),
      pattern: field(r, 'pattern', where, nonEmptyString).trim(),
      priority: field(r, 'priority', where, int),
      // Bedingungen gibt es erst seit 1.6.0 – fehlen sie, gilt die Regel wie bisher immer.
      direction: optionalField(r, 'direction', where, oneOf(DIRECTIONS), 'any'),
      minCents: optionalField(r, 'minCents', where, amountLimit, null),
      maxCents: optionalField(r, 'maxCents', where, amountLimit, null),
    };
    if (rule.matchType === 'regex' && !compileRuleRegex(rule.pattern)) {
      throw badRequest(`Datensicherung: ${where}.pattern ist kein gültiges Regex-Muster`);
    }
    const { minCents, maxCents } = rule;
    if (typeof minCents === 'number' && typeof maxCents === 'number' && minCents > maxCents) {
      throw badRequest(`Datensicherung: ${where}.minCents ist größer als maxCents`);
    }
    return rule;
  });

  const accounts: BackupAccount[] = list(input['accounts'], 'accounts').map((a, i) => {
    const where = `accounts[${i}]`;
    const name = field(a, 'name', where, nonEmptyString).trim();
    if (name.length > 100) throw badRequest(`Datensicherung: ${where}.name ist zu lang`);
    return {
      iban: normalizeIban(field(a, 'iban', where, nonEmptyString)),
      bank: field(a, 'bank', where, nonEmptyString).trim(),
      name,
      color: field(a, 'color', where, color),
      sort: field(a, 'sort', where, int),
      includeInReports: field(a, 'includeInReports', where, bool),
    };
  });

  const assignments: BackupAssignment[] = list(input['assignments'], 'assignments').map((a, i) => {
    const where = `assignments[${i}]`;
    return {
      iban: normalizeIban(field(a, 'iban', where, nonEmptyString)),
      bookingDate: field(
        a,
        'bookingDate',
        where,
        (v): v is string => anyString(v) && ISO_DATE.test(v),
      ),
      amountCents: field(a, 'amountCents', where, int),
      counterparty: field(a, 'counterparty', where, anyString),
      purposeHash: field(a, 'purposeHash', where, (v): v is string => anyString(v) && HASH.test(v)),
      occurrence: field(a, 'occurrence', where, (v): v is number => int(v) && v >= 0),
      category: field(a, 'category', where, nonEmptyString).trim(),
    };
  });

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: typeof input['exportedAt'] === 'string' ? input['exportedAt'] : '',
    appVersion: typeof input['appVersion'] === 'string' ? input['appVersion'] : '',
    categories,
    rules,
    accounts,
    assignments,
  };
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

interface CategoryRow {
  id: number;
  name: string;
  kind: CategoryKind;
  is_default: number;
  budget_cents: number | null;
}

/**
 * Budget einer importierten Kategorie: nur für Ausgaben; fehlt es in der Sicherung (vor 1.9.0),
 * bleibt das bisherige.
 */
function importedBudget(
  kind: CategoryKind,
  budget: number | null | undefined,
  previous: number | null,
): number | null {
  if (kind !== 'expense') return null;
  return budget === undefined ? previous : budget;
}

/**
 * Export und Import der Datensicherung (Kategorien, Regeln, Konten, manuelle Zuordnungen)
 * sowie die vorgemerkten Zuordnungen, die beim Import passender Auszüge angewendet werden.
 */
export class BackupService {
  private readonly version: string;
  private readonly reapply: () => number;

  constructor(
    private readonly db: Database,
    options: BackupServiceOptions = {},
  ) {
    this.version = options.version ?? '0.0.0';
    this.reapply = options.reapply ?? (() => 0);
  }

  export(): Backup {
    const categories: BackupCategory[] = this.db
      .prepare(
        'SELECT name, color, kind, sort, is_default, budget_cents FROM categories ORDER BY sort, name',
      )
      .all()
      .map((row) => ({
        name: String(row['name']),
        color: String(row['color']),
        kind: String(row['kind']) as CategoryKind,
        sort: Number(row['sort']),
        isDefault: Number(row['is_default']) === 1,
        budgetCents: row['budget_cents'] === null ? null : Number(row['budget_cents']),
      }));

    const rules: BackupRule[] = this.db
      .prepare(
        `SELECT c.name AS category, r.field, r.match_type, r.pattern, r.priority,
                r.direction, r.min_cents, r.max_cents
           FROM rules r JOIN categories c ON c.id = r.category_id
          ORDER BY r.priority, r.id`,
      )
      .all()
      .map((row) => ({
        category: String(row['category']),
        field: String(row['field']) as RuleField,
        matchType: String(row['match_type']) as RuleMatchType,
        pattern: String(row['pattern']),
        priority: Number(row['priority']),
        direction: String(row['direction']) as RuleDirection,
        minCents: row['min_cents'] === null ? null : Number(row['min_cents']),
        maxCents: row['max_cents'] === null ? null : Number(row['max_cents']),
      }));

    const accounts: BackupAccount[] = this.db
      .prepare(
        'SELECT iban, bank, name, color, sort, include_in_reports FROM accounts ORDER BY sort, id',
      )
      .all()
      .map((row) => ({
        iban: String(row['iban']),
        bank: String(row['bank']),
        name: String(row['name']),
        color: String(row['color']),
        sort: Number(row['sort']),
        includeInReports: Number(row['include_in_reports']) === 1,
      }));

    const categoryNames = new Map(
      this.db
        .prepare('SELECT id, name FROM categories')
        .all()
        .map((row) => [Number(row['id']), String(row['name'])]),
    );
    const toAssignment = (parts: AssignmentKeyParts, categoryId: number): BackupAssignment => ({
      iban: parts.iban,
      bookingDate: parts.bookingDate,
      amountCents: parts.amountCents,
      counterparty: parts.counterparty,
      purposeHash: parts.purposeHash,
      occurrence: parts.occurrence,
      category: categoryNames.get(categoryId) ?? '',
    });

    const assignments = new Map<string, BackupAssignment>();
    for (const tx of keyedTransactions(this.db)) {
      if (tx.categorySource !== 'manual' || tx.categoryId === null) continue;
      assignments.set(tx.key, toAssignment(tx, tx.categoryId));
    }
    // Noch nicht angewendete Zuordnungen gehen bei einer erneuten Sicherung nicht verloren.
    for (const row of this.pendingRows()) {
      if (!assignments.has(row.key)) assignments.set(row.key, toAssignment(row, row.categoryId));
    }

    return {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      appVersion: this.version,
      categories,
      rules,
      accounts,
      assignments: [...assignments.values()],
    };
  }

  import(input: unknown, mode: unknown): BackupImportResult {
    if (!MODES.includes(mode as BackupImportMode)) {
      throw badRequest('Ungültiger Modus (merge, replace)');
    }
    const backup = parseBackup(input);
    const result: BackupImportResult = {
      categoriesCreated: 0,
      categoriesUpdated: 0,
      categoriesDeleted: 0,
      rulesCreated: 0,
      rulesDeleted: 0,
      accountsCreated: 0,
      accountsUpdated: 0,
      assignmentsApplied: 0,
      assignmentsPending: 0,
      assignmentsSkipped: 0,
      reapplied: 0,
      warnings: [],
    };

    const replace = mode === 'replace';
    transaction(this.db, () => {
      // Regeln vor den Kategorien löschen, sonst entfernt ON DELETE CASCADE sie unbemerkt mit.
      if (replace) result.rulesDeleted = Number(this.db.prepare('DELETE FROM rules').run().changes);
      const categoryIds = this.importCategories(backup.categories, replace, result);
      this.importRules(backup.rules, categoryIds, result);
      this.importAccounts(backup.accounts, result);
      this.importAssignments(backup.assignments, categoryIds, result);
    });
    result.reapplied = this.reapply();
    return result;
  }

  status(): BackupStatus {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM pending_assignments').get();
    return { pendingAssignments: Number(row?.['n'] ?? 0) };
  }

  /** Verwirft alle vorgemerkten Zuordnungen; liefert deren Anzahl. */
  clearPending(): number {
    return Number(this.db.prepare('DELETE FROM pending_assignments').run().changes);
  }

  /**
   * Wendet vorgemerkte Zuordnungen auf die Buchungen eines Kontos an (z. B. direkt nach dem
   * Import eines Auszugs). Läuft innerhalb einer bereits geöffneten Transaktion.
   * Liefert die Zahl der zugeordneten Buchungen.
   */
  applyPendingInTransaction(accountId: number): number {
    const account = this.db.prepare('SELECT iban FROM accounts WHERE id = ?').get(accountId);
    if (!account) return 0;
    const iban = normalizeIban(String(account['iban']));
    const pending = this.pendingRows(iban);
    if (!pending.length) return 0;

    const byKey = new Map(keyedTransactions(this.db, accountId).map((tx) => [tx.key, tx]));
    const assign = this.db.prepare(
      "UPDATE transactions SET category_id = ?, category_source = 'manual', rule_id = NULL WHERE id = ?",
    );
    const remove = this.db.prepare('DELETE FROM pending_assignments WHERE key = ?');
    let count = 0;
    for (const row of pending) {
      const tx = byKey.get(row.key);
      if (!tx) continue;
      assign.run(row.categoryId, tx.id);
      remove.run(row.key);
      count++;
    }
    return count;
  }

  private pendingRows(iban?: string): (AssignmentKeyParts & { key: string; categoryId: number })[] {
    return this.db
      .prepare(
        `SELECT * FROM pending_assignments ${iban !== undefined ? 'WHERE iban = ?' : ''}
          ORDER BY iban, booking_date, key`,
      )
      .all(...(iban !== undefined ? [iban] : []))
      .map((row) => ({
        key: String(row['key']),
        iban: String(row['iban']),
        bookingDate: String(row['booking_date']),
        amountCents: Number(row['amount_cents']),
        counterparty: String(row['counterparty']),
        purposeHash: String(row['purpose_hash']),
        occurrence: Number(row['occurrence']),
        categoryId: Number(row['category_id']),
      }));
  }

  /**
   * Gleicht Kategorien über den Namen (ohne Groß-/Kleinschreibung) ab: vorhandene werden
   * aktualisiert, fehlende angelegt. Die Standardkategorien der Sicherung werden je Typ immer auf
   * die vorhandene Standardkategorie desselben Typs abgebildet; deren Typ ändert sich nie.
   * Bei `replace` werden alle übrigen Kategorien gelöscht.
   * Liefert die Zuordnung Name (klein) → ID.
   */
  private importCategories(
    categories: BackupCategory[],
    replace: boolean,
    result: BackupImportResult,
  ): Map<string, number> {
    const rows = this.db
      .prepare('SELECT id, name, kind, is_default, budget_cents FROM categories')
      .all() as unknown as CategoryRow[];
    const byName = new Map(rows.map((row) => [row.name.toLowerCase(), row]));
    const defaultRows = rows.filter((row) => Number(row.is_default) === 1);
    const defaultIds = new Set(defaultRows.map((row) => Number(row.id)));
    const ids = new Map<string, number>();

    const update = this.db.prepare(
      'UPDATE categories SET name = ?, color = ?, kind = ?, sort = ?, budget_cents = ? WHERE id = ?',
    );
    const insert = this.db.prepare(
      'INSERT INTO categories (name, color, kind, sort, budget_cents) VALUES (?, ?, ?, ?, ?)',
    );

    for (const category of categories) {
      const lower = category.name.toLowerCase();
      const defaultRow = category.isDefault
        ? defaultRows.find((row) => row.kind === category.kind)
        : undefined;
      if (defaultRow) {
        const sameName = byName.get(lower);
        let name = category.name;
        if (sameName && Number(sameName.id) !== Number(defaultRow.id)) {
          // Name ist bereits an eine andere Kategorie vergeben – Standardkategorie behält ihren.
          name = defaultRow.name;
          result.warnings.push(
            `Die Standardkategorie heißt weiterhin „${defaultRow.name}“, da „${category.name}“ bereits existiert.`,
          );
        }
        update.run(
          name,
          category.color,
          defaultRow.kind,
          category.sort,
          importedBudget(defaultRow.kind, category.budgetCents, defaultRow.budget_cents),
          defaultRow.id,
        );
        byName.delete(defaultRow.name.toLowerCase());
        defaultRow.name = name;
        byName.set(name.toLowerCase(), defaultRow);
        ids.set(lower, Number(defaultRow.id));
        result.categoriesUpdated++;
        continue;
      }

      const existing = byName.get(lower);
      if (existing) {
        // Typ einer Standardkategorie bleibt unverändert (sonst fehlte die Fallback-Kategorie).
        let kind = category.kind;
        if (defaultIds.has(Number(existing.id)) && kind !== existing.kind) {
          kind = existing.kind;
          result.warnings.push(
            `„${existing.name}“ ist eine Standardkategorie und behält ihren Typ.`,
          );
        }
        update.run(
          existing.name,
          category.color,
          kind,
          category.sort,
          importedBudget(kind, category.budgetCents, existing.budget_cents),
          existing.id,
        );
        ids.set(lower, Number(existing.id));
        result.categoriesUpdated++;
      } else {
        const { lastInsertRowid } = insert.run(
          category.name,
          category.color,
          category.kind,
          category.sort,
          importedBudget(category.kind, category.budgetCents, null),
        );
        const row: CategoryRow = {
          id: Number(lastInsertRowid),
          name: category.name,
          kind: category.kind,
          is_default: 0,
          budget_cents: null,
        };
        byName.set(lower, row);
        ids.set(lower, row.id);
        result.categoriesCreated++;
      }
    }

    if (replace) {
      const keep = new Set([...ids.values(), ...defaultIds]);
      const remove = this.db.prepare('DELETE FROM categories WHERE id = ?');
      for (const row of byName.values()) {
        if (keep.has(Number(row.id))) continue;
        // Trigger setzt deren Buchungen je nach Vorzeichen auf „Sonstiges“ bzw.
        // „Sonstige Einnahmen“ zurück.
        remove.run(row.id);
        result.categoriesDeleted++;
      }
    }
    return ids;
  }

  private categoryId(ids: Map<string, number>, name: string): number | undefined {
    const known = ids.get(name.toLowerCase());
    if (known !== undefined) return known;
    const row = this.db.prepare('SELECT id FROM categories WHERE name = ?').get(name);
    return row ? Number(row['id']) : undefined;
  }

  private importRules(
    rules: BackupRule[],
    ids: Map<string, number>,
    result: BackupImportResult,
  ): void {
    // Gleiche Regel = gleiche Kategorie, gleiches Muster und gleiche Bedingungen
    const signature = (
      categoryId: number,
      r: Pick<
        BackupRule,
        'field' | 'matchType' | 'pattern' | 'direction' | 'minCents' | 'maxCents'
      >,
    ) =>
      JSON.stringify([
        categoryId,
        r.field,
        r.matchType,
        r.pattern.toUpperCase(),
        r.direction ?? 'any',
        r.minCents ?? null,
        r.maxCents ?? null,
      ]);
    const existing = new Set(
      this.db
        .prepare(
          'SELECT category_id, field, match_type, pattern, direction, min_cents, max_cents FROM rules',
        )
        .all()
        .map((row) =>
          signature(Number(row['category_id']), {
            field: String(row['field']) as RuleField,
            matchType: String(row['match_type']) as RuleMatchType,
            pattern: String(row['pattern']),
            direction: String(row['direction']) as RuleDirection,
            minCents: row['min_cents'] === null ? null : Number(row['min_cents']),
            maxCents: row['max_cents'] === null ? null : Number(row['max_cents']),
          }),
        ),
    );
    const insert = this.db.prepare(
      `INSERT INTO rules (category_id, field, match_type, pattern, priority, direction, min_cents, max_cents)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const missing = new Set<string>();
    for (const rule of rules) {
      const categoryId = this.categoryId(ids, rule.category);
      if (categoryId === undefined) {
        missing.add(rule.category);
        continue;
      }
      const sig = signature(categoryId, rule);
      if (existing.has(sig)) continue;
      insert.run(
        categoryId,
        rule.field,
        rule.matchType,
        rule.pattern,
        rule.priority,
        rule.direction ?? 'any',
        rule.minCents ?? null,
        rule.maxCents ?? null,
      );
      existing.add(sig);
      result.rulesCreated++;
    }
    for (const name of missing) {
      result.warnings.push(`Regeln für die unbekannte Kategorie „${name}“ wurden übersprungen.`);
    }
  }

  /** Konten über die IBAN abgleichen; fehlende werden ohne Auszüge angelegt. */
  private importAccounts(accounts: BackupAccount[], result: BackupImportResult): void {
    const byIban = new Map(
      this.db
        .prepare('SELECT id, iban FROM accounts')
        .all()
        .map((row) => [normalizeIban(String(row['iban'])), Number(row['id'])]),
    );
    const update = this.db.prepare(
      'UPDATE accounts SET name = ?, color = ?, sort = ?, include_in_reports = ? WHERE id = ?',
    );
    const insert = this.db.prepare(
      'INSERT INTO accounts (iban, bank, name, color, sort, include_in_reports) VALUES (?, ?, ?, ?, ?, ?)',
    );
    for (const account of accounts) {
      const include = account.includeInReports ? 1 : 0;
      const id = byIban.get(account.iban);
      if (id !== undefined) {
        update.run(account.name, account.color, account.sort, include, id);
        result.accountsUpdated++;
      } else {
        const { lastInsertRowid } = insert.run(
          account.iban,
          account.bank,
          account.name,
          account.color,
          account.sort,
          include,
        );
        byIban.set(account.iban, Number(lastInsertRowid));
        result.accountsCreated++;
      }
    }
  }

  /** Wendet Zuordnungen auf vorhandene Buchungen an; nicht zuordenbare werden vorgemerkt. */
  private importAssignments(
    assignments: BackupAssignment[],
    ids: Map<string, number>,
    result: BackupImportResult,
  ): void {
    const byKey = new Map(keyedTransactions(this.db).map((tx) => [tx.key, tx]));
    const assign = this.db.prepare(
      "UPDATE transactions SET category_id = ?, category_source = 'manual', rule_id = NULL WHERE id = ?",
    );
    const removePending = this.db.prepare('DELETE FROM pending_assignments WHERE key = ?');
    const upsertPending = this.db.prepare(
      `INSERT OR REPLACE INTO pending_assignments
         (key, iban, booking_date, amount_cents, counterparty, purpose_hash, occurrence, category_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    // Doppelte Schlüssel: der letzte Eintrag gewinnt.
    const unique = new Map(assignments.map((a) => [assignmentKey(a), a]));
    const missing = new Set<string>();
    for (const [key, assignment] of unique) {
      const categoryId = this.categoryId(ids, assignment.category);
      if (categoryId === undefined) {
        missing.add(assignment.category);
        result.assignmentsSkipped++;
        continue;
      }
      const tx = byKey.get(key);
      if (tx) {
        assign.run(categoryId, tx.id);
        removePending.run(key);
        result.assignmentsApplied++;
      } else {
        upsertPending.run(
          key,
          assignment.iban,
          assignment.bookingDate,
          assignment.amountCents,
          assignment.counterparty.trim(),
          assignment.purposeHash.toLowerCase(),
          assignment.occurrence,
          categoryId,
        );
        result.assignmentsPending++;
      }
    }
    for (const name of missing) {
      result.warnings.push(
        `Manuelle Zuordnungen zur unbekannten Kategorie „${name}“ wurden übersprungen.`,
      );
    }
  }
}
