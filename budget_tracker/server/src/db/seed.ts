import type { DatabaseSync } from 'node:sqlite';
import type {
  CategoryKind,
  RuleDirection,
  RuleField,
  RuleMatchType,
} from '../../../shared/api-types.js';

/** Fallback-Kategorie für Abbuchungen ohne passende Regel. */
export const DEFAULT_CATEGORY_NAME = 'Sonstiges';
/** Fallback-Kategorie für Gutschriften ohne passende Regel. */
export const DEFAULT_INCOME_CATEGORY_NAME = 'Sonstige Einnahmen';

/** Typen mit eigener Fallback-Kategorie (`is_default = 1`, je Typ genau eine). */
export type DefaultCategoryKind = Extract<CategoryKind, 'expense' | 'income'>;

/** Name und Farbe der Fallback-Kategorien je Typ (Seed und {@link ensureDefaultCategories}). */
export const DEFAULT_CATEGORIES: Record<DefaultCategoryKind, { name: string; color: string }> = {
  expense: { name: DEFAULT_CATEGORY_NAME, color: '#bdbdbd' },
  income: { name: DEFAULT_INCOME_CATEGORY_NAME, color: '#a5d6a7' },
};

/** Fallback-Typ einer Buchung ohne Regeltreffer: Gutschriften → Einnahme, sonst Ausgabe. */
export const defaultKindFor = (amountCents: number): DefaultCategoryKind =>
  amountCents > 0 ? 'income' : 'expense';

interface SeedRule {
  pattern: string;
  field?: RuleField;
  matchType?: RuleMatchType;
  priority?: number;
  direction?: RuleDirection;
}

interface SeedCategory {
  name: string;
  color: string;
  kind: CategoryKind;
  rules: SeedRule[];
}

const contains = (pattern: string, priority = 50, field: RuleField = 'any'): SeedRule => ({
  pattern,
  priority,
  field,
  matchType: 'contains',
});

// Kurze Kürzel als Regex mit Wortgrenzen, damit z. B. "ESSO" nicht in "ESPRESSO" trifft.
const word = (pattern: string, priority = 50, field: RuleField = 'any'): SeedRule => ({
  pattern: `\\b${pattern}\\b`,
  priority,
  field,
  matchType: 'regex',
});

/** Standardkategorie vom Typ „Sparen“ (seit 1.8.0, siehe {@link ensureSavingsCategory}). */
export const SAVINGS_CATEGORY_NAME = 'Sparen & Anlegen';

/**
 * Vordefinierte Kategorien und Regeln. Prioritäten: kleinere Zahl wird zuerst geprüft.
 * 10 Umbuchungen, 20 Einnahmen, 25 Sparen, 30 spezifische Abos, 50 Händler, 60 generische Begriffe,
 * 80–90 Sammeldienste.
 */
export const SEED_CATEGORIES: SeedCategory[] = [
  {
    name: 'Lebensmittel & Einkäufe',
    color: '#4caf50',
    kind: 'expense',
    rules: [
      contains('REWE'),
      contains('EDEKA'),
      contains('ALDI'),
      contains('LIDL'),
      contains('KAUFLAND'),
      word('NETTO', 50, 'counterparty'),
      contains('PENNY'),
    ],
  },
  {
    name: 'Drogerie',
    color: '#e91e63',
    kind: 'expense',
    rules: [word('DM', 50, 'counterparty'), contains('DM-DROGERIE'), contains('ROSSMANN')],
  },
  {
    name: 'Streaming & Abos',
    color: '#9c27b0',
    kind: 'expense',
    rules: [
      contains('NETFLIX', 30),
      contains('SPOTIFY', 30),
      contains('DISNEY', 30),
      contains('DAZN', 30),
      contains('YOUTUBE', 30),
      contains('AMAZON PRIME', 30),
      contains('PRIME VIDEO', 30),
    ],
  },
  {
    name: 'Versicherungen',
    color: '#3f51b5',
    kind: 'expense',
    rules: [
      contains('ALLIANZ'),
      contains('HUK'),
      word('ERGO'),
      word('AXA'),
      contains('DEVK'),
      contains('VERSICHERUNG', 60),
    ],
  },
  {
    name: 'Wohnen & Miete',
    color: '#795548',
    kind: 'expense',
    rules: [contains('MIETE', 60), contains('HAUSGELD', 60), contains('NEBENKOSTEN', 60)],
  },
  {
    name: 'Energie',
    color: '#ff9800',
    kind: 'expense',
    rules: [contains('STADTWERKE'), contains('E.ON'), contains('VATTENFALL')],
  },
  {
    name: 'Telekommunikation',
    color: '#00bcd4',
    kind: 'expense',
    rules: [
      contains('TELEKOM'),
      contains('VODAFONE'),
      word('O2'),
      contains('TELEFONICA'),
      contains('1&1'),
    ],
  },
  {
    name: 'Mobilität',
    color: '#607d8b',
    kind: 'expense',
    rules: [word('ARAL'), contains('SHELL'), word('ESSO'), contains('DB VERTRIEB')],
  },
  {
    name: 'Online-Shopping',
    color: '#ff5722',
    kind: 'expense',
    rules: [contains('AMAZON', 80), contains('PAYPAL', 90)],
  },
  {
    name: 'Gesundheit',
    color: '#f44336',
    kind: 'expense',
    rules: [contains('APOTHEKE')],
  },
  {
    name: 'Bargeld',
    color: '#8bc34a',
    kind: 'expense',
    rules: [
      contains('GELDAUTOMAT', 40),
      contains('BARGELDAUSZAHLUNG', 40),
      contains('BARGELD', 45),
    ],
  },
  {
    name: 'Einnahmen',
    color: '#2e7d32',
    kind: 'income',
    rules: [
      contains('GEHALT', 20),
      word('LOHN', 20),
      contains('KINDERGELD', 20),
      contains('FAMILIENKASSE', 20),
    ],
  },
  {
    name: SAVINGS_CATEGORY_NAME,
    color: '#009688',
    kind: 'savings',
    // Nur Abbuchungen: Sparplan-Lastschriften und Überweisungen aufs Depot-Verrechnungskonto.
    // Gutschriften aus dem Depot (Erträge, Verkäufe) bleiben unberührt.
    rules: [
      { ...contains('SPARPLAN', 25), direction: 'out' },
      { ...contains('WERTPAPIER', 25), direction: 'out' },
      { ...contains('VERRECHNUNGSKONTO', 25), direction: 'out' },
      { ...word('DEPOT', 25), direction: 'out' },
    ],
  },
  {
    name: 'Umbuchungen',
    color: '#9e9e9e',
    kind: 'transfer',
    rules: [contains('UMBUCHUNG', 10), contains('ÜBERTRAG', 10), contains('UEBERTRAG', 10)],
  },
  { ...DEFAULT_CATEGORIES.income, kind: 'income', rules: [] },
  { ...DEFAULT_CATEGORIES.expense, kind: 'expense', rules: [] },
];

const isDefaultSeed = (category: SeedCategory): boolean =>
  (category.kind === 'expense' || category.kind === 'income') &&
  DEFAULT_CATEGORIES[category.kind].name === category.name;

/** Legt Standardkategorien und -regeln an. Nur bei der Erstinitialisierung aufrufen. */
export function seedDefaults(db: DatabaseSync): void {
  const insertCategory = db.prepare(
    'INSERT INTO categories (name, color, kind, sort, is_default) VALUES (?, ?, ?, ?, ?)',
  );
  SEED_CATEGORIES.forEach((category, index) => {
    const isDefault = isDefaultSeed(category) ? 1 : 0;
    const { lastInsertRowid } = insertCategory.run(
      category.name,
      category.color,
      category.kind,
      (index + 1) * 10,
      isDefault,
    );
    insertSeedRules(db, Number(lastInsertRowid), category.rules);
  });
}

function insertSeedRules(db: DatabaseSync, categoryId: number, rules: SeedRule[]): void {
  const insertRule = db.prepare(
    `INSERT INTO rules (category_id, field, match_type, pattern, priority, direction)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  for (const rule of rules) {
    insertRule.run(
      categoryId,
      rule.field ?? 'any',
      rule.matchType ?? 'contains',
      rule.pattern,
      rule.priority ?? 50,
      rule.direction ?? 'any',
    );
  }
}

/**
 * Schlüssel in der Tabelle `settings`: gesetzt, sobald die Kategorie „Sparen & Anlegen“ einmal
 * angelegt (oder bewusst übersprungen) wurde. Löscht der Nutzer sie danach, bleibt sie gelöscht.
 */
export const SAVINGS_SEEDED_KEY = 'seed.savingsCategory';

function markSavingsSeeded(db: DatabaseSync): void {
  db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run(
    SAVINGS_SEEDED_KEY,
    'true',
  );
}

/**
 * Ergänzt in bestehenden Datenbanken (vor 1.8.0) einmalig die Kategorie „Sparen & Anlegen“ mit
 * ihren Standardregeln. Vorhandene Kategorien und Regeln bleiben unverändert: Gibt es bereits
 * eine Kategorie dieses Namens (gleich welchen Typs), wird nichts angelegt. Die neue Kategorie
 * steht hinter den vorhandenen; bestehende Buchungen ordnet erst „Regeln neu anwenden“ zu.
 * Gibt die ID der angelegten Kategorie zurück, sonst `null`.
 */
export function ensureSavingsCategory(db: DatabaseSync): number | null {
  if (db.prepare('SELECT 1 FROM settings WHERE key = ?').get(SAVINGS_SEEDED_KEY)) return null;
  markSavingsSeeded(db);
  if (db.prepare('SELECT 1 FROM categories WHERE name = ?').get(SAVINGS_CATEGORY_NAME)) return null;

  const seed = SEED_CATEGORIES.find((c) => c.name === SAVINGS_CATEGORY_NAME)!;
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO categories (name, color, kind, sort)
       VALUES (?, ?, ?, (SELECT COALESCE(MAX(sort), 0) + 10 FROM categories WHERE is_default = 0))`,
    )
    .run(seed.name, seed.color, seed.kind);
  insertSeedRules(db, Number(lastInsertRowid), seed.rules);
  return Number(lastInsertRowid);
}

/**
 * Index und Trigger rund um die Fallback-Kategorien. Werden bei jedem Start idempotent ersetzt,
 * damit bestehende Datenbanken (Schema v3 mit nur einer Fallback-Kategorie) ohne Neuanlage
 * weiterlaufen. Die Tabellen selbst bleiben unverändert.
 */
const DEFAULT_CATEGORY_DDL = `
DROP INDEX IF EXISTS categories_single_default;
CREATE UNIQUE INDEX IF NOT EXISTS categories_default_per_kind ON categories (kind) WHERE is_default = 1;

DROP TRIGGER IF EXISTS categories_protect_default;
CREATE TRIGGER categories_protect_default
BEFORE DELETE ON categories
WHEN OLD.is_default = 1
BEGIN
  SELECT RAISE(ABORT, 'Die Standardkategorie kann nicht gelöscht werden');
END;

-- Buchungen einer gelöschten Kategorie fallen je nach Vorzeichen auf "Sonstige Einnahmen"
-- (Gutschrift) oder "Sonstiges" (Abbuchung) zurück.
DROP TRIGGER IF EXISTS categories_reassign_on_delete;
CREATE TRIGGER categories_reassign_on_delete
BEFORE DELETE ON categories
WHEN OLD.is_default = 0
BEGIN
  UPDATE transactions
     SET category_id     = (SELECT c.id FROM categories c
                             WHERE c.is_default = 1
                               AND c.kind = CASE WHEN transactions.amount_cents > 0
                                                 THEN 'income' ELSE 'expense' END),
         category_source = 'default',
         rule_id         = NULL
   WHERE category_id = OLD.id;
END;
`;

/**
 * Stellt sicher, dass es je Typ (Ausgabe, Einnahme) genau eine Fallback-Kategorie gibt
 * (bei jedem Start, auch für bestehende Datenbanken). Fehlt eine, wird eine gleichnamige
 * Kategorie desselben Typs übernommen oder eine neue angelegt. Gibt die IDs je Typ zurück.
 */
export function ensureDefaultCategories(db: DatabaseSync): Record<DefaultCategoryKind, number> {
  // Fallback-Kategorien anderer Typen (z. B. per API umgestellt) wieder zu normalen machen.
  db.prepare(
    "UPDATE categories SET is_default = 0 WHERE is_default = 1 AND kind NOT IN ('expense', 'income')",
  ).run();
  db.exec(DEFAULT_CATEGORY_DDL);
  return {
    expense: ensureDefaultCategory(db, 'expense'),
    income: ensureDefaultCategory(db, 'income'),
  };
}

function ensureDefaultCategory(db: DatabaseSync, kind: DefaultCategoryKind): number {
  const existing = db
    .prepare('SELECT id FROM categories WHERE is_default = 1 AND kind = ?')
    .get(kind);
  if (existing) return Number(existing['id']);

  const { name, color } = DEFAULT_CATEGORIES[kind];
  const byName = db.prepare('SELECT id, kind FROM categories WHERE name = ?').get(name);
  if (byName && byName['kind'] === kind) {
    db.prepare('UPDATE categories SET is_default = 1 WHERE id = ?').run(byName['id']);
    return Number(byName['id']);
  }
  // Name bereits von einer Kategorie anderen Typs belegt → freien Namen wählen
  let candidate = name;
  for (let n = 2; db.prepare('SELECT 1 FROM categories WHERE name = ?').get(candidate); n++)
    candidate = `${name} (${n})`;
  const { lastInsertRowid } = db
    .prepare(
      'INSERT INTO categories (name, color, kind, sort, is_default) VALUES (?, ?, ?, 9999, 1)',
    )
    .run(candidate, color, kind);
  return Number(lastInsertRowid);
}
