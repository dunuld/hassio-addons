import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  Rule,
  RulePreview,
  RuleStats,
  TransactionPatchResult,
} from '../../shared/api-types.js';
import {
  Categorizer,
  covers,
  matchesConditions,
  type RuleDefinition,
} from '../src/categorization/categorizer.js';
import { RULE_PREVIEW_LIMIT } from '../src/categorization/rule-analysis.js';
import { createApp } from '../src/app.js';
import { openDatabase, type Database } from '../src/db/database.js';
import { categoryId, insertTransactions } from './helpers.js';

let db: Database;
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  db = openDatabase(':memory:');
  // Nur eigene Regeln, damit Treffer und Verdeckungen eindeutig sind.
  db.exec('DELETE FROM rules');
  app = createApp(db);
});
afterEach(() => db.close());

const api = () => request(app);
const createRule = async (body: Record<string, unknown>) =>
  (await api().post('/api/rules').send(body).expect(201)).body as Rule;

const definition = (overrides: Partial<RuleDefinition> = {}): RuleDefinition => ({
  field: 'counterparty',
  matchType: 'contains',
  pattern: 'ARBEITGEBER',
  direction: 'any',
  minCents: null,
  maxCents: null,
  ...overrides,
});

describe('matchesConditions', () => {
  const any = { direction: 'any', minCents: null, maxCents: null } as const;

  it('prüft die Richtung über das Vorzeichen', () => {
    expect(matchesConditions({ ...any, direction: 'in' }, 100)).toBe(true);
    expect(matchesConditions({ ...any, direction: 'in' }, -100)).toBe(false);
    expect(matchesConditions({ ...any, direction: 'out' }, -100)).toBe(true);
    expect(matchesConditions({ ...any, direction: 'out' }, 100)).toBe(false);
    expect(matchesConditions(any, 0)).toBe(true);
    expect(matchesConditions({ ...any, direction: 'in' }, 0)).toBe(false);
  });

  it('prüft den Betrag ohne Vorzeichen, Grenzen einschließlich', () => {
    const small = { ...any, minCents: 100, maxCents: 1000 };
    expect(matchesConditions(small, -100)).toBe(true);
    expect(matchesConditions(small, -1000)).toBe(true);
    expect(matchesConditions(small, 1000)).toBe(true);
    expect(matchesConditions(small, -99)).toBe(false);
    expect(matchesConditions(small, -1001)).toBe(false);
    expect(matchesConditions({ ...any, minCents: 5000 }, -999999)).toBe(true);
    expect(matchesConditions({ ...any, maxCents: 0 }, 0)).toBe(true);
  });
});

describe('covers', () => {
  it('erkennt „enthält“-Regeln, die eine spätere immer verdecken', () => {
    expect(covers(definition({ pattern: 'arbeit' }), definition())).toBe(true);
    expect(covers(definition({ field: 'any' }), definition())).toBe(true);
    expect(covers(definition({ field: 'any' }), definition({ field: 'purpose' }))).toBe(true);
    expect(covers(definition(), definition({ direction: 'in', minCents: 5, maxCents: 9 }))).toBe(
      true,
    );
    expect(
      covers(definition({ minCents: 100, maxCents: 1000 }), definition({ minCents: 100 })),
    ).toBe(false);
    expect(
      covers(
        definition({ minCents: 100, maxCents: 1000 }),
        definition({ minCents: 200, maxCents: 900 }),
      ),
    ).toBe(true);
  });

  it('ist im Zweifel zurückhaltend', () => {
    // Engeres Feld, anderes Muster, engere Bedingungen oder Regex → keine sichere Aussage
    expect(covers(definition(), definition({ field: 'any' }))).toBe(false);
    expect(covers(definition({ pattern: 'ARBEITGEBER AG' }), definition())).toBe(false);
    expect(covers(definition({ direction: 'in' }), definition())).toBe(false);
    expect(covers(definition({ direction: 'in' }), definition({ direction: 'out' }))).toBe(false);
    expect(covers(definition({ minCents: 100 }), definition())).toBe(false);
    expect(covers(definition({ maxCents: 100 }), definition())).toBe(false);
    expect(covers(definition({ matchType: 'regex' }), definition())).toBe(false);
  });
});

describe('Categorizer mit Bedingungen', () => {
  it('unterscheidet Gehalt und Kantine desselben Arbeitgebers', () => {
    const salary = categoryId(db, 'Einnahmen');
    const food = categoryId(db, 'Lebensmittel & Einkäufe');
    db.prepare(
      `INSERT INTO rules (category_id, field, pattern, priority, direction) VALUES (?, 'counterparty', 'ARBEITGEBER', 10, 'in')`,
    ).run(salary);
    db.prepare(
      `INSERT INTO rules (category_id, field, pattern, priority, direction, max_cents) VALUES (?, 'counterparty', 'ARBEITGEBER', 20, 'out', 5000)`,
    ).run(food);
    const categorizer = new Categorizer(db);
    const apply = (amountCents: number) =>
      categorizer.apply({ counterparty: 'Arbeitgeber GmbH', purpose: '', amountCents });

    expect(apply(300000)).toMatchObject({ categoryId: salary, source: 'rule' });
    expect(apply(-4200)).toMatchObject({ categoryId: food, source: 'rule' });
    // Größere Abbuchung: keine Regel greift → Fallback
    expect(apply(-9000)).toMatchObject({ source: 'default', ruleId: null });
  });
});

describe('api/rules – Bedingungen', () => {
  it('legt Regeln mit Bedingungen an, ändert und entfernt sie', async () => {
    const cat = categoryId(db, 'Einnahmen');
    const rule = await createRule({ categoryId: cat, pattern: 'X' });
    expect(rule).toMatchObject({ direction: 'any', minCents: null, maxCents: null });

    const patched = (
      await api()
        .patch(`/api/rules/${rule.id}`)
        .send({ direction: 'in', minCents: 100, maxCents: 2000 })
        .expect(200)
    ).body as Rule;
    expect(patched).toMatchObject({ direction: 'in', minCents: 100, maxCents: 2000, pattern: 'X' });

    // Andere Felder ändern lässt die Bedingungen unverändert; null entfernt eine Grenze.
    const again = (
      await api().patch(`/api/rules/${rule.id}`).send({ pattern: 'Y', maxCents: null }).expect(200)
    ).body as Rule;
    expect(again).toMatchObject({ direction: 'in', minCents: 100, maxCents: null, pattern: 'Y' });
  });

  it.each([
    [{ direction: 'rein' }, 'Richtung'],
    [{ minCents: -1 }, 'Betragsgrenzen'],
    [{ maxCents: 1.5 }, 'Betragsgrenzen'],
    [{ minCents: '100' }, 'Betragsgrenzen'],
    [{ minCents: 500, maxCents: 100 }, '„von“'],
  ])('validiert %o', async (conditions, message) => {
    const cat = categoryId(db, 'Einnahmen');
    const res = await api()
      .post('/api/rules')
      .send({ categoryId: cat, pattern: 'X', ...conditions })
      .expect(400);
    expect(res.body.error).toContain(message);
  });
});

describe('api/rules/preview', () => {
  let salary: number;
  let food: number;
  beforeEach(() => {
    salary = categoryId(db, 'Einnahmen');
    food = categoryId(db, 'Lebensmittel & Einkäufe');
    insertTransactions(db, [
      { date: '2026-10-01', counterparty: 'Arbeitgeber AG', amountCents: 300000 },
      { date: '2026-10-15', counterparty: 'Arbeitgeber AG', amountCents: -4500 },
      {
        date: '2026-11-01',
        counterparty: 'Arbeitgeber AG',
        amountCents: 300000,
        categoryId: salary,
        source: 'manual',
      },
      { date: '2026-11-15', counterparty: 'Arbeitgeber AG', amountCents: -3800 },
      { date: '2026-11-20', counterparty: 'Bäcker', amountCents: -300 },
    ]);
  });

  const preview = async (body: Record<string, unknown>) =>
    (await api().post('/api/rules/preview').send(body).expect(200)).body as RulePreview;

  it('zählt Treffer, andere Kategorien und feste Zuordnungen und listet die Treffer', async () => {
    const result = await preview({
      categoryId: salary,
      field: 'counterparty',
      pattern: 'arbeitgeber',
      direction: 'in',
    });
    expect(result).toMatchObject({
      matchCount: 2,
      otherCategoryCount: 1,
      fixedCount: 1,
      shadowedCount: 0,
      shadowedBy: [],
      coveredBy: null,
    });
    // neueste zuerst
    expect(result.transactions.map((t) => t.bookingDate)).toEqual(['2026-11-01', '2026-10-01']);

    const small = await preview({
      categoryId: food,
      pattern: 'ARBEITGEBER',
      direction: 'out',
      maxCents: 4000,
    });
    expect(small.matchCount).toBe(1);
    expect(small.transactions[0]).toMatchObject({ amountCents: -3800 });
    // Nichts wird gespeichert
    expect((await api().get('/api/rules')).body).toEqual([]);
  });

  it('meldet Treffer, die eine Regel mit höherer Priorität abfängt', async () => {
    const broad = await createRule({ categoryId: salary, pattern: 'ARBEITGEBER', priority: 10 });
    const result = await preview({
      categoryId: food,
      pattern: 'ARBEITGEBER',
      direction: 'out',
      priority: 50,
    });
    expect(result).toMatchObject({
      matchCount: 2,
      shadowedCount: 2,
      shadowedBy: [broad.id],
      coveredBy: broad.id,
    });
    // Mit höherer Priorität greift der Entwurf zuerst.
    const first = await preview({
      categoryId: food,
      pattern: 'ARBEITGEBER',
      direction: 'out',
      priority: 5,
    });
    expect(first).toMatchObject({ shadowedCount: 0, coveredBy: null });
  });

  it('ersetzt beim Bearbeiten die gespeicherte Regel', async () => {
    const rule = await createRule({ categoryId: salary, pattern: 'ARBEITGEBER', priority: 10 });
    // Ohne ruleId würde die gespeicherte Regel den Entwurf verdecken.
    const result = await preview({ ruleId: rule.id, direction: 'out' });
    expect(result).toMatchObject({ matchCount: 2, shadowedCount: 0, coveredBy: null });
    expect(result.transactions.every((t) => t.amountCents < 0)).toBe(true);

    await api().post('/api/rules/preview').send({ ruleId: 99999 }).expect(404);
    await api().post('/api/rules/preview').send({ ruleId: 'x' }).expect(400);
  });

  it('validiert den Entwurf wie beim Anlegen', async () => {
    await api().post('/api/rules/preview').send({ categoryId: salary }).expect(400);
    await api()
      .post('/api/rules/preview')
      .send({ categoryId: salary, pattern: '(', matchType: 'regex' })
      .expect(400);
  });

  it(`begrenzt die Liste auf ${RULE_PREVIEW_LIMIT} Buchungen`, async () => {
    insertTransactions(
      db,
      Array.from({ length: RULE_PREVIEW_LIMIT + 5 }, () => ({
        date: '2025-01-01',
        counterparty: 'Viele',
        amountCents: -1,
      })),
      'DE00MANY',
    );
    const result = await preview({ categoryId: food, pattern: 'VIELE' });
    expect(result.matchCount).toBe(RULE_PREVIEW_LIMIT + 5);
    expect(result.transactions).toHaveLength(RULE_PREVIEW_LIMIT);
  });
});

describe('api/rules/analysis', () => {
  it('meldet Regeln, die nie greifen', async () => {
    const salary = categoryId(db, 'Einnahmen');
    const food = categoryId(db, 'Lebensmittel & Einkäufe');
    insertTransactions(db, [
      { date: '2026-10-01', counterparty: 'REWE Markt', amountCents: -2000 },
      { date: '2026-10-02', counterparty: 'REWE Markt', purpose: 'Pfand', amountCents: 50 },
      { date: '2026-10-03', counterparty: 'Arbeitgeber', amountCents: 300000 },
    ]);
    const rewe = await createRule({ categoryId: food, pattern: 'REWE', priority: 10 });
    // Statisch verdeckt: „REWE MARKT“ enthält „REWE“
    const reweMarkt = await createRule({ categoryId: salary, pattern: 'REWE MARKT', priority: 20 });
    // Nur durch die vorhandenen Buchungen verdeckt (Regex wird nicht statisch verglichen)
    const pfand = await createRule({
      categoryId: salary,
      matchType: 'regex',
      pattern: 'pfand',
      priority: 30,
    });
    const arbeitgeber = await createRule({ categoryId: salary, pattern: 'ARBEITGEBER' });
    const unused = await createRule({ categoryId: salary, pattern: 'NIEMAND' });

    const stats = (await api().get('/api/rules/analysis').expect(200)).body as RuleStats[];
    expect(stats.map((s) => s.ruleId)).toEqual([
      rewe.id,
      reweMarkt.id,
      pfand.id,
      arbeitgeber.id,
      unused.id,
    ]);
    const byId = new Map(stats.map((s) => [s.ruleId, s]));
    expect(byId.get(rewe.id)).toEqual({
      ruleId: rewe.id,
      matchCount: 2,
      effectiveCount: 2,
      shadowedBy: [],
      coveredBy: null,
    });
    expect(byId.get(reweMarkt.id)).toMatchObject({
      matchCount: 2,
      effectiveCount: 0,
      shadowedBy: [rewe.id],
      coveredBy: rewe.id,
    });
    expect(byId.get(pfand.id)).toMatchObject({
      matchCount: 1,
      effectiveCount: 0,
      shadowedBy: [rewe.id],
      coveredBy: null,
    });
    expect(byId.get(arbeitgeber.id)).toMatchObject({ matchCount: 1, effectiveCount: 1 });
    expect(byId.get(unused.id)).toMatchObject({ matchCount: 0, effectiveCount: 0 });

    // Mit Richtung eingeschränkt greift die Regel für die Gutschrift wieder.
    await api().patch(`/api/rules/${rewe.id}`).send({ direction: 'out' }).expect(200);
    const after = (await api().get('/api/rules/analysis')).body as RuleStats[];
    expect(after.find((s) => s.ruleId === reweMarkt.id)).toMatchObject({
      effectiveCount: 1,
      coveredBy: null,
    });
  });
});

describe('Regel aus Buchung anlegen', () => {
  let ids: number[];
  let food: number;
  beforeEach(() => {
    food = categoryId(db, 'Lebensmittel & Einkäufe');
    ids = insertTransactions(db, [
      {
        date: '2026-10-15',
        counterparty: 'Arbeitgeber AG',
        purpose: 'Kantine Oktober',
        amountCents: -4500,
      },
      { date: '2026-10-16', counterparty: '', purpose: '', amountCents: -100 },
    ]);
  });

  const patch = (id: number, body: Record<string, unknown>) =>
    api().patch(`/api/transactions/${id}`).send(body);

  it('übernimmt Muster aus dem Verwendungszweck und Bedingungen', async () => {
    const res = (
      await patch(ids[0]!, {
        categoryId: food,
        createRule: true,
        rule: { field: 'purpose', pattern: ' kantine ', direction: 'out', maxCents: 10000 },
      }).expect(200)
    ).body as TransactionPatchResult;
    expect(res.rule).toMatchObject({
      categoryId: food,
      field: 'purpose',
      matchType: 'contains',
      pattern: 'kantine',
      priority: 100,
      direction: 'out',
      minCents: null,
      maxCents: 10000,
    });
    expect(res.transaction).toMatchObject({ categoryId: food, categorySource: 'manual' });
  });

  it('verwendet ohne Muster den Text des gewählten Feldes', async () => {
    const res = (
      await patch(ids[0]!, { categoryId: food, createRule: true, rule: { field: 'purpose' } })
    ).body as TransactionPatchResult;
    expect(res.rule).toMatchObject({ field: 'purpose', pattern: 'KANTINE OKTOBER' });
  });

  it('prüft die Regel, bevor die Buchung geändert wird', async () => {
    const res = await patch(ids[0]!, {
      categoryId: food,
      createRule: true,
      rule: { minCents: 500, maxCents: 100 },
    }).expect(400);
    expect(res.body.error).toContain('„von“');
    expect(
      db.prepare('SELECT category_source FROM transactions WHERE id = ?').get(ids[0]!)?.[
        'category_source'
      ],
    ).toBe('default');

    const empty = await patch(ids[1]!, {
      categoryId: food,
      createRule: true,
      rule: { field: 'purpose' },
    }).expect(400);
    expect(empty.body.error).toContain('Verwendungszweck');
    expect((await api().get('/api/rules')).body).toEqual([]);
  });
});
