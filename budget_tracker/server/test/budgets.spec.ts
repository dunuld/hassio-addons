import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  Backup,
  Category,
  CategoryTotal,
  MonthlyReport,
  TrendReport,
} from '../../shared/api-types.js';
import { createApp } from '../src/app.js';
import { MAX_BUDGET_CENTS } from '../src/budget.js';
import { openDatabase, type Database } from '../src/db/database.js';
import { BACKUP_FORMAT } from '../src/services/backup.service.js';
import { budgetSummary } from '../src/services/report.service.js';
import { categoryId, insertTransactions } from './helpers.js';

let db: Database;
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  db = openDatabase(':memory:');
  app = createApp(db, { version: '9.9.9' });
});
afterEach(() => db.close());

const api = () => request(app);
const FOOD = 'Lebensmittel & Einkäufe';

async function setBudget(id: number, budgetCents: number | null): Promise<Category> {
  return (await api().patch(`/api/categories/${id}`).send({ budgetCents }).expect(200))
    .body as Category;
}

describe('Budgets je Kategorie (#64) – api/categories', () => {
  it('liefert ohne Budget budgetCents: null', async () => {
    const list = (await api().get('/api/categories').expect(200)).body as Category[];
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((c) => c.budgetCents === null)).toBe(true);
  });

  it('legt Ausgabenkategorien mit Budget an, ändert und entfernt es', async () => {
    const created = (
      await api()
        .post('/api/categories')
        .send({ name: 'Freizeit', color: '#123abc', kind: 'expense', budgetCents: 15000 })
        .expect(201)
    ).body as Category;
    expect(created).toMatchObject({ name: 'Freizeit', budgetCents: 15000 });

    expect(await setBudget(created.id, 20000)).toMatchObject({ budgetCents: 20000 });
    // Andere Felder ändern lässt das Budget unverändert
    const renamed = (
      await api().patch(`/api/categories/${created.id}`).send({ name: 'Hobby' }).expect(200)
    ).body as Category;
    expect(renamed).toMatchObject({ name: 'Hobby', budgetCents: 20000 });
    expect(await setBudget(created.id, null)).toMatchObject({ budgetCents: null });
  });

  it('entfernt das Budget, wenn der Typ von Ausgabe wechselt', async () => {
    const food = categoryId(db, FOOD);
    await setBudget(food, 60000);
    const changed = (
      await api().patch(`/api/categories/${food}`).send({ kind: 'savings' }).expect(200)
    ).body as Category;
    expect(changed).toMatchObject({ kind: 'savings', budgetCents: null });
  });

  it('lehnt Budgets für andere Typen als Ausgaben ab', async () => {
    const res = await api()
      .post('/api/categories')
      .send({ name: 'Lohn', color: '#123abc', kind: 'income', budgetCents: 100 })
      .expect(400);
    expect(res.body.error).toContain('Ausgabenkategorien');
    const income = categoryId(db, 'Einnahmen');
    await api().patch(`/api/categories/${income}`).send({ budgetCents: 100 }).expect(400);
    // `null` ist auch für andere Typen erlaubt (kein Budget)
    await setBudget(income, null);
    // Typwechsel mit Budget in einem Schritt
    const food = categoryId(db, FOOD);
    await api()
      .patch(`/api/categories/${food}`)
      .send({ kind: 'income', budgetCents: 100 })
      .expect(400);
  });

  it.each([0, -100, 12.5, '100', MAX_BUDGET_CENTS + 1])(
    'validiert budgetCents %o',
    async (value) => {
      const food = categoryId(db, FOOD);
      const res = await api()
        .patch(`/api/categories/${food}`)
        .send({ budgetCents: value })
        .expect(400);
      expect(res.body.error).toContain('Budget');
    },
  );

  it('prüft das Budget auch in der Datenbank', () => {
    expect(() => db.exec('UPDATE categories SET budget_cents = 0')).toThrow(/CHECK/);
  });
});

describe('Budgets je Kategorie (#64) – Berichte', () => {
  beforeEach(() => {
    const food = categoryId(db, FOOD);
    const drug = categoryId(db, 'Drogerie');
    const income = categoryId(db, 'Einnahmen');
    db.prepare('UPDATE categories SET budget_cents = ? WHERE id = ?').run(60000, food);
    db.prepare('UPDATE categories SET budget_cents = ? WHERE id = ?').run(5000, drug);
    insertTransactions(db, [
      { date: '2026-11-03', amountCents: -40000, categoryId: food },
      { date: '2026-11-10', amountCents: -10000, categoryId: food },
      { date: '2026-11-12', amountCents: 2000, categoryId: food },
      { date: '2026-11-15', amountCents: 300000, categoryId: income },
    ]);
  });

  it('liefert Budget je Kategorie und Budget gesamt vs. ausgegeben', async () => {
    const report = (
      await api().get('/api/reports/monthly').query({ year: 2026, month: 11 }).expect(200)
    ).body as MonthlyReport;
    const byName = (name: string) => report.categories.find((c) => c.name === name)!;
    expect(byName(FOOD)).toMatchObject({ totalCents: -48000, budgetCents: 60000 });
    // Kategorie ohne Buchungen im Monat behält ihr Budget
    expect(byName('Drogerie')).toMatchObject({ totalCents: 0, budgetCents: 5000 });
    expect(byName('Einnahmen').budgetCents).toBeNull();
    expect(report.budget).toEqual({ budgetCents: 65000, spentCents: 48000 });
  });

  it('liefert budget: null ohne Budgets', async () => {
    db.exec('UPDATE categories SET budget_cents = NULL');
    const report = (
      await api().get('/api/reports/monthly').query({ year: 2026, month: 11 }).expect(200)
    ).body as MonthlyReport;
    expect(report.budget).toBeNull();
    expect(report.categories.every((c) => c.budgetCents === null)).toBe(true);
  });

  it('liefert das Budget im Verlauf je Kategorie', async () => {
    const report = (
      await api().get('/api/reports/trend').query({ from: '2026-10', to: '2026-11' }).expect(200)
    ).body as TrendReport;
    const food = report.categories.find((c) => c.name === FOOD);
    expect(food).toMatchObject({ kind: 'expense', budgetCents: 60000 });
    expect(report.categories.find((c) => c.name === 'Einnahmen')?.budgetCents).toBeNull();
  });

  it('budgetSummary zählt Erstattungsüberschüsse nicht als negativ', () => {
    const total = (totalCents: number, budgetCents: number | null): CategoryTotal => ({
      categoryId: 1,
      name: 'X',
      color: '#000000',
      kind: 'expense',
      totalCents,
      count: 1,
      budgetCents,
    });
    expect(budgetSummary([total(-1000, null)])).toBeNull();
    expect(budgetSummary([total(-1000, 500), total(300, 1000), total(-200, null)])).toEqual({
      budgetCents: 1500,
      spentCents: 1000,
    });
  });
});

describe('Budgets je Kategorie (#64) – Datensicherung', () => {
  const backup = (categories: Backup['categories']): Backup => ({
    format: BACKUP_FORMAT,
    version: 1,
    exportedAt: '2026-12-01T00:00:00.000Z',
    appVersion: '1.9.0',
    categories,
    rules: [],
    accounts: [],
    assignments: [],
  });

  it('exportiert Budgets', async () => {
    await setBudget(categoryId(db, FOOD), 60000);
    const exported = (await api().get('/api/backup').expect(200)).body as Backup;
    expect(exported.categories.find((c) => c.name === FOOD)?.budgetCents).toBe(60000);
    expect(exported.categories.find((c) => c.name === 'Einnahmen')?.budgetCents).toBeNull();
  });

  it('importiert Budgets; ohne Feld (vor 1.9.0) bleibt das vorhandene Budget', async () => {
    const food = categoryId(db, FOOD);
    const drug = categoryId(db, 'Drogerie');
    await setBudget(food, 60000);
    await setBudget(drug, 5000);
    await api()
      .post('/api/backup/import')
      .send({
        mode: 'merge',
        backup: backup([
          { name: FOOD, color: '#000000', kind: 'expense', sort: 1, isDefault: false },
          {
            name: 'Drogerie',
            color: '#000000',
            kind: 'expense',
            sort: 2,
            isDefault: false,
            budgetCents: null,
          },
          {
            name: 'Reisen',
            color: '#111111',
            kind: 'expense',
            sort: 3,
            isDefault: false,
            budgetCents: 25000,
          },
          // Budget bei anderem Typ wird ignoriert
          {
            name: 'Nebenjob',
            color: '#222222',
            kind: 'income',
            sort: 4,
            isDefault: false,
            budgetCents: 100,
          },
        ]),
      })
      .expect(200);
    const list = (await api().get('/api/categories').expect(200)).body as Category[];
    const budgetOf = (name: string) => list.find((c) => c.name === name)?.budgetCents;
    expect(budgetOf(FOOD)).toBe(60000);
    expect(budgetOf('Drogerie')).toBeNull();
    expect(budgetOf('Reisen')).toBe(25000);
    expect(budgetOf('Nebenjob')).toBeNull();
  });

  it('lehnt ungültige Budgets in der Sicherung ab', async () => {
    const res = await api()
      .post('/api/backup/import')
      .send({
        mode: 'merge',
        backup: backup([
          {
            name: 'Reisen',
            color: '#111111',
            kind: 'expense',
            sort: 3,
            isDefault: false,
            budgetCents: -5,
          },
        ]),
      })
      .expect(400);
    expect(res.body.error).toContain('categories[0].budgetCents');
  });
});
