import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  Account,
  AppSettings,
  Category,
  MonthlyReport,
  Rule,
  Transaction,
  TrendReport,
  YearlyReport,
} from '../../shared/api-types.js';
import { createApp } from '../src/app.js';
import { openDatabase, type Database } from '../src/db/database.js';
import {
  DEFAULT_CATEGORY_NAME,
  DEFAULT_INCOME_CATEGORY_NAME,
  SAVINGS_CATEGORY_NAME,
} from '../src/db/seed.js';
import { MAX_TREND_MONTHS } from '../src/routes/reports.js';
import { accountId, categoryId, insertTransactions } from './helpers.js';

let db: Database;
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  db = openDatabase(':memory:');
  app = createApp(db);
});
afterEach(() => db.close());

const api = () => request(app);

describe('api/categories', () => {
  it('listet, legt an, ändert und löscht Kategorien', async () => {
    const list = (await api().get('/api/categories').expect(200)).body as Category[];
    expect(list.filter((c) => c.isDefault).map((c) => [c.name, c.kind])).toEqual([
      [DEFAULT_INCOME_CATEGORY_NAME, 'income'],
      [DEFAULT_CATEGORY_NAME, 'expense'],
    ]);

    const created = (
      await api()
        .post('/api/categories')
        .send({ name: '  Hobby ', color: '#123abc', kind: 'expense', sort: 5 })
        .expect(201)
    ).body as Category;
    expect(created).toMatchObject({
      name: 'Hobby',
      color: '#123abc',
      kind: 'expense',
      sort: 5,
      isDefault: false,
    });

    await api().get(`/api/categories/${created.id}`).expect(200, created);

    const patched = (
      await api()
        .patch(`/api/categories/${created.id}`)
        .send({ color: '#000000', sort: 7 })
        .expect(200)
    ).body as Category;
    expect(patched).toMatchObject({ name: 'Hobby', color: '#000000', sort: 7 });

    await api().delete(`/api/categories/${created.id}`).expect(204);
    await api().get(`/api/categories/${created.id}`).expect(404);
  });

  it.each([
    [{ color: '#000000', kind: 'expense' }, 'Name'],
    [{ name: 'X', color: 'rot', kind: 'expense' }, 'Farbe'],
    [{ name: 'X', color: '#000000', kind: 'other' }, 'Typ'],
    [{ name: 'X', color: '#000000', kind: 'expense', sort: 1.5 }, 'sort'],
  ])('validiert POST %o', async (body, message) => {
    const res = await api().post('/api/categories').send(body).expect(400);
    expect(res.body.error).toContain(message);
  });

  it('validiert PATCH statt Datenbankfehler (500) zu liefern', async () => {
    const id = categoryId(db, 'Bargeld');
    await api().patch(`/api/categories/${id}`).send({ color: 'red' }).expect(400);
    await api().patch(`/api/categories/${id}`).send({ kind: 'x' }).expect(400);
    await api().patch(`/api/categories/${id}`).send({ name: '   ' }).expect(400);
    await api().patch('/api/categories/99999').send({ name: 'X' }).expect(404);
  });

  it('meldet doppelte Namen mit 409 (auch case-insensitive)', async () => {
    const res = await api()
      .post('/api/categories')
      .send({ name: 'bargeld', color: '#000000', kind: 'expense' })
      .expect(409);
    expect(res.body).toMatchObject({ code: 'NAME_EXISTS' });
    await api()
      .patch(`/api/categories/${categoryId(db, 'Drogerie')}`)
      .send({ name: 'Bargeld' })
      .expect(409);
  });

  it.each([DEFAULT_CATEGORY_NAME, DEFAULT_INCOME_CATEGORY_NAME])(
    'schützt die Standardkategorie %s vor dem Löschen (409)',
    async (name) => {
      const res = await api()
        .delete(`/api/categories/${categoryId(db, name)}`)
        .expect(409);
      expect(res.body).toMatchObject({ code: 'DEFAULT_CATEGORY' });
    },
  );

  it('verbietet, den Typ einer Standardkategorie zu ändern (409)', async () => {
    const id = categoryId(db, DEFAULT_INCOME_CATEGORY_NAME);
    const res = await api().patch(`/api/categories/${id}`).send({ kind: 'expense' }).expect(409);
    expect(res.body).toMatchObject({ code: 'DEFAULT_CATEGORY' });
    // Name, Farbe und unveränderter Typ bleiben änderbar
    await api()
      .patch(`/api/categories/${id}`)
      .send({ name: 'Diverse Eingänge', color: '#00ff00', kind: 'income' })
      .expect(200);
  });

  it('setzt Buchungen einer gelöschten Kategorie auf die Standardkategorie zurück', async () => {
    const bargeld = categoryId(db, 'Bargeld');
    const [id] = insertTransactions(db, [
      { date: '2026-10-01', amountCents: -5000, categoryId: bargeld, source: 'manual' },
    ]);
    await api().delete(`/api/categories/${bargeld}`).expect(204);
    expect(
      db.prepare('SELECT category_id, category_source FROM transactions WHERE id = ?').get(id!),
    ).toEqual({
      category_id: categoryId(db, DEFAULT_CATEGORY_NAME),
      category_source: 'default',
    });
  });

  it('setzt Gutschriften einer gelöschten Kategorie auf „Sonstige Einnahmen“ zurück', async () => {
    const bargeld = categoryId(db, 'Bargeld');
    const [id] = insertTransactions(db, [
      { date: '2026-10-01', amountCents: 5000, categoryId: bargeld, source: 'manual' },
    ]);
    await api().delete(`/api/categories/${bargeld}`).expect(204);
    expect(
      db.prepare('SELECT category_id, category_source FROM transactions WHERE id = ?').get(id!),
    ).toEqual({
      category_id: categoryId(db, DEFAULT_INCOME_CATEGORY_NAME),
      category_source: 'default',
    });
  });

  it('validiert IDs', async () => {
    await api().get('/api/categories/abc').expect(400);
    await api().delete('/api/categories/0').expect(400);
    await api().delete('/api/categories/99999').expect(404);
  });
});

describe('api/rules', () => {
  it('legt Regeln mit Standardwerten an, ändert und löscht sie', async () => {
    const cat = categoryId(db, 'Bargeld');
    const rule = (
      await api().post('/api/rules').send({ categoryId: cat, pattern: ' foo ' }).expect(201)
    ).body as Rule;
    expect(rule).toMatchObject({
      categoryId: cat,
      field: 'any',
      matchType: 'contains',
      pattern: 'foo',
      priority: 100,
    });

    const list = (await api().get('/api/rules').expect(200)).body as Rule[];
    expect(list.at(-1)).toEqual(rule);
    // nach Priorität sortiert
    expect(list.map((r) => r.priority)).toEqual(
      [...list.map((r) => r.priority)].sort((a, b) => a - b),
    );

    const patched = (
      await api()
        .patch(`/api/rules/${rule.id}`)
        .send({ matchType: 'regex', pattern: '^foo\\d+', priority: 5 })
        .expect(200)
    ).body as Rule;
    expect(patched).toMatchObject({
      matchType: 'regex',
      pattern: '^foo\\d+',
      priority: 5,
      field: 'any',
    });
    await api().get(`/api/rules/${rule.id}`).expect(200, patched);

    await api().delete(`/api/rules/${rule.id}`).expect(204);
    await api().get(`/api/rules/${rule.id}`).expect(404);
    await api().delete(`/api/rules/${rule.id}`).expect(404);
  });

  it.each([
    [{ pattern: 'x' }, 'Kategorie'],
    [{ categoryId: 1, pattern: '  ' }, 'Muster'],
    [{ categoryId: 1, pattern: 'x', field: 'iban' }, 'Feld'],
    [{ categoryId: 1, pattern: 'x', matchType: 'glob' }, 'Vergleich'],
    [{ categoryId: 1, pattern: 'x', priority: 'hoch' }, 'Priorität'],
    [{ categoryId: 1, pattern: '(', matchType: 'regex' }, 'Regex'],
    // Mit u-Flag ungültig – muss bei Validierung und Auswertung gleich behandelt werden
    [{ categoryId: 1, pattern: '\\-', matchType: 'regex' }, 'Regex'],
  ])('validiert POST %o', async (body, message) => {
    const res = await api().post('/api/rules').send(body).expect(400);
    expect(res.body.error).toContain(message);
  });

  it('meldet unbekannte Kategorien mit 404', async () => {
    await api().post('/api/rules').send({ categoryId: 99999, pattern: 'x' }).expect(404);
    const [rule] = (await api().get('/api/rules')).body as Rule[];
    await api().patch(`/api/rules/${rule!.id}`).send({ categoryId: 99999 }).expect(404);
    await api()
      .patch(`/api/rules/${rule!.id}`)
      .send({ matchType: 'regex', pattern: '[' })
      .expect(400);
    await api().patch('/api/rules/99999').send({ pattern: 'x' }).expect(404);
  });

  it('wendet Regeln per reapply erneut an', async () => {
    insertTransactions(db, [{ date: '2026-10-01', counterparty: 'REWE', amountCents: -100 }]);
    await api().post('/api/rules/reapply').expect(200, { updated: 1 });
    await api().post('/api/rules/reapply').expect(200, { updated: 0 });
  });
});

describe('api/transactions', () => {
  let ids: number[];
  beforeEach(() => {
    ids = insertTransactions(db, [
      { date: '2026-03-05', counterparty: 'REWE', purpose: 'Einkauf', amountCents: -2000 },
      { date: '2026-03-31', counterparty: '100% Rabatt_Shop', amountCents: -500 },
      { date: '2026-04-01', counterparty: 'Arbeitgeber', purpose: 'GEHALT', amountCents: 300000 },
      { date: '2026-12-31', counterparty: 'Silvester', amountCents: -100 },
    ]);
    insertTransactions(
      db,
      [{ date: '2027-01-01', counterparty: 'Neujahr', amountCents: -100 }],
      'DE00OTHER',
    );
  });

  const list = async (query: Record<string, string | number>) =>
    ((await api().get('/api/transactions').query(query).expect(200)).body as Transaction[]).map(
      (t) => t.counterparty,
    );

  it('filtert nach Monat (Zahlen statt String-Verkettung)', async () => {
    expect(await list({ year: 2026, month: 3 })).toEqual(['REWE', '100% Rabatt_Shop']);
    expect(await list({ year: 2026, month: 4 })).toEqual(['Arbeitgeber']);
    expect(await list({ year: 2026, month: 12 })).toEqual(['Silvester']);
    expect(await list({})).toHaveLength(5);
  });

  it('sucht in Empfänger und Verwendungszweck, % und _ wörtlich', async () => {
    expect(await list({ q: 'gehalt' })).toEqual(['Arbeitgeber']);
    expect(await list({ q: '%' })).toEqual(['100% Rabatt_Shop']);
    expect(await list({ q: '_' })).toEqual(['100% Rabatt_Shop']);
  });

  it('filtert nach Kategorie', async () => {
    const bargeld = categoryId(db, 'Bargeld');
    db.prepare('UPDATE transactions SET category_id = ? WHERE id = ?').run(bargeld, ids[1]!);
    expect(await list({ categoryId: bargeld })).toEqual(['100% Rabatt_Shop']);
  });

  it.each([{ month: 13, year: 2026 }, { month: 'x', year: 2026 }, { categoryId: -1 }])(
    'validiert Filter %o',
    async (query) => {
      await api().get('/api/transactions').query(query).expect(400);
    },
  );

  it('ordnet manuell zu und legt optional eine Regel an', async () => {
    const bargeld = categoryId(db, 'Bargeld');
    const res = await api()
      .patch(`/api/transactions/${ids[0]}`)
      .send({ categoryId: bargeld, createRule: true })
      .expect(200);
    expect(res.body.transaction).toMatchObject({
      categoryId: bargeld,
      categorySource: 'manual',
      ruleId: null,
    });
    expect(res.body.rule).toMatchObject({
      categoryId: bargeld,
      field: 'counterparty',
      matchType: 'contains',
      pattern: 'REWE',
    });

    const noRule = await api()
      .patch(`/api/transactions/${ids[1]}`)
      .send({ categoryId: bargeld })
      .expect(200);
    expect(noRule.body.rule).toBeUndefined();
  });

  it('validiert PATCH', async () => {
    await api().patch(`/api/transactions/${ids[0]}`).send({}).expect(400);
    await api().patch('/api/transactions/99999').send({ categoryId: 1 }).expect(404);
    await api().patch(`/api/transactions/${ids[0]}`).send({ categoryId: 99999 }).expect(404);
    const [empty] = insertTransactions(db, [{ date: '2026-05-01', amountCents: -1 }], 'DE00EMPTY');
    await api()
      .patch(`/api/transactions/${empty}`)
      .send({ categoryId: 1, createRule: true })
      .expect(400);
  });
});

describe('api/reports', () => {
  beforeEach(() => {
    const food = categoryId(db, 'Lebensmittel & Einkäufe');
    const income = categoryId(db, 'Einnahmen');
    const transfer = categoryId(db, 'Umbuchungen');
    insertTransactions(db, [
      { date: '2026-11-03', amountCents: -2500, categoryId: food },
      { date: '2026-11-30', amountCents: -1500, categoryId: food },
      { date: '2026-11-15', amountCents: 300000, categoryId: income },
      { date: '2026-11-20', amountCents: -100000, categoryId: transfer },
    ]);
    insertTransactions(
      db,
      [{ date: '2026-12-01', amountCents: -999, categoryId: food }],
      'DE00DEC',
    );
  });

  it('berechnet die Monatsübersicht ohne Umbuchungen', async () => {
    const report = (
      await api().get('/api/reports/monthly').query({ year: 2026, month: 11 }).expect(200)
    ).body as MonthlyReport;
    expect(report).toMatchObject({
      year: 2026,
      month: 11,
      incomeCents: 300000,
      expenseCents: -4000,
      balanceCents: 296000,
    });
    expect(report.categories.find((c) => c.name === 'Lebensmittel & Einkäufe')).toMatchObject({
      totalCents: -4000,
      count: 2,
    });
    expect(report.categories.some((c) => c.kind === 'transfer')).toBe(false);
  });

  it('zählt Gutschriften ohne Regel nach „Regeln neu anwenden“ als Einnahme (#62)', async () => {
    // Stand vor der Korrektur: Gutschrift ohne Regel liegt in „Sonstiges“ (Ausgabe)
    const fallback = categoryId(db, DEFAULT_CATEGORY_NAME);
    const drug = categoryId(db, 'Drogerie');
    insertTransactions(
      db,
      [
        { date: '2026-11-05', counterparty: 'Unbekannt', amountCents: -1000, categoryId: fallback },
        { date: '2026-11-06', counterparty: 'Privat', amountCents: 5000, categoryId: fallback },
        // Erstattung per Regel → mindert weiterhin die Ausgaben der Kategorie
        { date: '2026-11-07', counterparty: 'ROSSMANN', amountCents: 300, categoryId: drug },
      ],
      'DE00NOV',
    );

    // Buchungen aus beforeEach sind ohne Empfänger zugeordnet → als manuell festhalten
    db.prepare("UPDATE transactions SET category_source = 'manual' WHERE counterparty = ''").run();
    await api().post('/api/rules/reapply').expect(200);
    const report = (
      await api().get('/api/reports/monthly').query({ year: 2026, month: 11 }).expect(200)
    ).body as MonthlyReport;
    expect(report).toMatchObject({ incomeCents: 305000, expenseCents: -4700 });
    const byName = (name: string) => report.categories.find((c) => c.name === name);
    expect(byName(DEFAULT_CATEGORY_NAME)).toMatchObject({ totalCents: -1000, count: 1 });
    expect(byName(DEFAULT_INCOME_CATEGORY_NAME)).toMatchObject({
      kind: 'income',
      totalCents: 5000,
      count: 1,
    });
    expect(byName('Drogerie')).toMatchObject({ kind: 'expense', totalCents: 300 });
  });

  it('berechnet den Trend über Jahresgrenzen', async () => {
    const report = (
      await api().get('/api/reports/trend').query({ from: '2026-11', to: '2027-01' }).expect(200)
    ).body as TrendReport;
    expect(report.months.map((m) => m.month)).toEqual(['2026-11', '2026-12', '2027-01']);
    const food = categoryId(db, 'Lebensmittel & Einkäufe');
    expect(report.months[1]!.totals).toEqual([{ categoryId: food, totalCents: -999 }]);
    expect(report.months[2]!.totals).toEqual([]);
    expect(report.categories.some((c) => c.kind === 'transfer')).toBe(false);
  });

  it.each([
    ['/api/reports/monthly', {}],
    ['/api/reports/monthly', { year: 2026, month: 13 }],
    ['/api/reports/trend', { from: '2026-01' }],
    ['/api/reports/trend', { from: '2026-02', to: '2026-01' }],
    // Monat 13 hätte früher eine Endlosschleife ausgelöst
    ['/api/reports/trend', { from: '2025-13', to: '2026-01' }],
    ['/api/reports/trend', { from: '2000-01', to: `${2000 + MAX_TREND_MONTHS / 12}-01` }],
  ])('validiert %s %o', async (url, query) => {
    await api().get(url).query(query).expect(400);
  });
});

describe('api/reports/yearly', () => {
  let food: number;
  let income: number;
  let hidden: number;

  beforeEach(() => {
    food = categoryId(db, 'Lebensmittel & Einkäufe');
    income = categoryId(db, 'Einnahmen');
    const transfer = categoryId(db, 'Umbuchungen');
    insertTransactions(
      db,
      [
        { date: '2026-01-10', counterparty: 'REWE', amountCents: -2000, categoryId: food },
        {
          date: '2026-01-25',
          counterparty: 'Arbeitgeber',
          amountCents: 300000,
          categoryId: income,
        },
        { date: '2026-03-05', counterparty: 'EDEKA', amountCents: -1000, categoryId: food },
        // Erstattung in einer Ausgabenkategorie mindert die Ausgaben
        { date: '2026-03-06', counterparty: 'EDEKA', amountCents: 500, categoryId: food },
        { date: '2026-03-20', counterparty: 'Sparen', amountCents: -50000, categoryId: transfer },
        { date: '2025-06-01', counterparty: 'REWE', amountCents: -6000, categoryId: food },
        {
          date: '2025-06-30',
          counterparty: 'Arbeitgeber',
          amountCents: 200000,
          categoryId: income,
        },
        { date: '2027-01-02', counterparty: 'REWE', amountCents: -999, categoryId: food },
      ],
      'DE01',
    );
    hidden = accountId(db, 'DE03', false);
    insertTransactions(
      db,
      [{ date: '2026-02-01', counterparty: 'ALDI', amountCents: -7777, categoryId: food }],
      'DE03',
    );
  });

  const yearly = async (query: Record<string, string | number>) =>
    (await api().get('/api/reports/yearly').query(query).expect(200)).body as YearlyReport;

  it('berechnet Monate, Kategorien, Durchschnitt und Vorjahr wie die Monatsübersicht', async () => {
    const report = await yearly({ year: 2026 });
    expect(report).toMatchObject({
      year: 2026,
      incomeCents: 300000,
      expenseCents: -2500,
      balanceCents: 297500,
      monthCount: 2,
      previous: { incomeCents: 200000, expenseCents: -6000, balanceCents: 194000 },
    });
    expect(report.months).toHaveLength(12);
    expect(report.months[0]).toEqual({
      month: 1,
      incomeCents: 300000,
      expenseCents: -2000,
      savingsCents: 0,
      balanceCents: 298000,
      savingsRate: 0,
    });
    expect(report.months[1]).toEqual({
      month: 2,
      incomeCents: 0,
      expenseCents: 0,
      savingsCents: 0,
      balanceCents: 0,
      savingsRate: null,
    });
    expect(report.months[2]).toMatchObject({ expenseCents: -500, balanceCents: -500 });
    expect(report.categories.some((c) => (c.kind as string) === 'transfer')).toBe(false);

    const foodRow = report.categories.find((c) => c.categoryId === food)!;
    expect(foodRow).toMatchObject({
      kind: 'expense',
      totalCents: -2500,
      averageCents: -1250,
      previousTotalCents: -6000,
    });
    expect(foodRow.months).toEqual([-2000, 0, -500, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

    // Jede Monatszeile stimmt mit der Monatsübersicht überein
    for (const month of [1, 3]) {
      const monthly = (
        await api().get('/api/reports/monthly').query({ year: 2026, month }).expect(200)
      ).body as MonthlyReport;
      expect(report.months[month - 1]).toEqual({
        month,
        incomeCents: monthly.incomeCents,
        expenseCents: monthly.expenseCents,
        savingsCents: monthly.savingsCents,
        balanceCents: monthly.balanceCents,
        savingsRate: monthly.savingsRate,
      });
    }
  });

  it('beachtet den Konto-Filter', async () => {
    const hiddenReport = await yearly({ year: 2026, accountId: hidden });
    expect(hiddenReport).toMatchObject({ expenseCents: -7777, incomeCents: 0, monthCount: 1 });
    expect(hiddenReport.categories.find((c) => c.categoryId === food)?.averageCents).toBe(-7777);
  });

  it('liefert ein leeres Jahr ohne Division durch null', async () => {
    const report = await yearly({ year: 2020 });
    expect(report).toMatchObject({ incomeCents: 0, expenseCents: 0, monthCount: 0 });
    expect(report.categories.every((c) => c.averageCents === 0)).toBe(true);
  });

  it('exportiert die Jahresübersicht als CSV für Excel', async () => {
    const res = await api()
      .get('/api/reports/yearly/csv')
      .query({ year: 2026 })
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="haushaltsbuch-jahresuebersicht-2026.csv"',
    );
    const body = res.body as Buffer;
    expect([...body.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const lines = body.toString('utf8').slice(1).split('\r\n');
    expect(lines[0]).toBe('Monat;Einnahmen;Ausgaben;Sparen;Saldo;Sparquote (%)');
    expect(lines[1]).toBe('Januar 2026;3000,00;-20,00;0,00;2980,00;0,00');
    // Ohne Einnahmen keine Sparquote
    expect(lines[2]).toBe('Februar 2026;0,00;0,00;0,00;0,00;');
    expect(lines[13]).toBe('Summe;3000,00;-25,00;0,00;2975,00;0,00');
    expect(lines[14]).toBe('Vorjahr 2025;2000,00;-60,00;0,00;1940,00;0,00');
    expect(lines[15]).toBe('Veränderung zum Vorjahr;1000,00;35,00;0,00;1035,00');
    expect(lines[16]).toBe('');
    expect(lines[17]).toBe(
      'Kategorie;Typ;Januar;Februar;März;April;Mai;Juni;Juli;August;September;Oktober;November;' +
        'Dezember;Summe;Monatsdurchschnitt (2 Monate);Vorjahr 2025;Veränderung zum Vorjahr',
    );
    // Nur Kategorien mit Buchungen in einem der beiden Jahre
    const categoryLines = lines.slice(18, -1);
    expect(categoryLines).toHaveLength(2);
    expect(categoryLines).toContain(
      'Lebensmittel & Einkäufe;Ausgabe;-20,00;0,00;-5,00;0,00;0,00;0,00;0,00;0,00;0,00;0,00;0,00;' +
        '0,00;-25,00;-12,50;-60,00;35,00',
    );
    expect(categoryLines.find((l) => l.startsWith('Einnahmen;'))).toMatch(
      /^Einnahmen;Einnahme;3000,00;.*;3000,00;1500,00;2000,00;1000,00$/,
    );
    expect(lines.at(-1)).toBe('');
  });

  it.each([
    ['/api/reports/yearly', {}],
    ['/api/reports/yearly', { year: 'x' }],
    ['/api/reports/yearly', { year: 1800 }],
    ['/api/reports/yearly/csv', {}],
    ['/api/reports/yearly', { year: 2026, accountId: 0 }],
  ])('validiert %s %o', async (url, query) => {
    await api().get(url).query(query).expect(400);
  });
});

describe('Sparen & Anlegen (#65)', () => {
  let food: number;
  let income: number;
  let savings: number;

  beforeEach(() => {
    food = categoryId(db, 'Lebensmittel & Einkäufe');
    income = categoryId(db, 'Einnahmen');
    savings = categoryId(db, SAVINGS_CATEGORY_NAME);
    insertTransactions(db, [
      { date: '2026-11-01', counterparty: 'Arbeitgeber', amountCents: 300000, categoryId: income },
      { date: '2026-11-03', counterparty: 'REWE', amountCents: -4000, categoryId: food },
      {
        date: '2026-11-02',
        counterparty: 'ING',
        purpose: 'Wertpapier-Sparplan',
        amountCents: -30000,
        categoryId: savings,
      },
      {
        date: '2026-11-15',
        counterparty: 'Max Mustermann',
        purpose: 'Depot-Verrechnungskonto',
        amountCents: -7345,
        categoryId: savings,
      },
    ]);
    insertTransactions(
      db,
      [
        {
          date: '2025-11-01',
          counterparty: 'Arbeitgeber',
          amountCents: 200000,
          categoryId: income,
        },
        { date: '2025-11-02', counterparty: 'ING', amountCents: -10000, categoryId: savings },
      ],
      'DE00PREV',
    );
  });

  it('zählt Sparen getrennt von den Ausgaben und berechnet die Sparquote', async () => {
    const report = (
      await api().get('/api/reports/monthly').query({ year: 2026, month: 11 }).expect(200)
    ).body as MonthlyReport;
    expect(report).toMatchObject({
      incomeCents: 300000,
      expenseCents: -4000,
      savingsCents: -37345,
      // Einnahmen − Ausgaben − Sparen
      balanceCents: 258655,
      // 373,45 € von 3.000 € = 12,448 % → eine Nachkommastelle
      savingsRate: 12.4,
    });
    expect(report.categories.find((c) => c.categoryId === savings)).toMatchObject({
      name: SAVINGS_CATEGORY_NAME,
      kind: 'savings',
      totalCents: -37345,
      count: 2,
    });

    // Ohne Einnahmen keine Sparquote
    const empty = (
      await api().get('/api/reports/monthly').query({ year: 2026, month: 10 }).expect(200)
    ).body as MonthlyReport;
    expect(empty).toMatchObject({ savingsCents: 0, balanceCents: 0, savingsRate: null });
  });

  it('liefert Sparen im Verlauf als eigene Kategorie', async () => {
    const report = (
      await api().get('/api/reports/trend').query({ from: '2026-10', to: '2026-11' }).expect(200)
    ).body as TrendReport;
    expect(report.categories.find((c) => c.id === savings)?.kind).toBe('savings');
    expect(report.months[1]!.totals).toContainEqual({ categoryId: savings, totalCents: -37345 });
  });

  it('zeigt Sparen in Jahresübersicht und CSV-Export', async () => {
    const report = (await api().get('/api/reports/yearly').query({ year: 2026 }).expect(200))
      .body as YearlyReport;
    expect(report).toMatchObject({
      savingsCents: -37345,
      balanceCents: 258655,
      savingsRate: 12.4,
      previous: { savingsCents: -10000, balanceCents: 190000, savingsRate: 5 },
    });
    expect(report.months[10]).toMatchObject({ savingsCents: -37345, savingsRate: 12.4 });
    expect(report.categories.find((c) => c.categoryId === savings)).toMatchObject({
      kind: 'savings',
      totalCents: -37345,
      previousTotalCents: -10000,
    });

    const lines = (
      await api().get('/api/reports/yearly/csv').query({ year: 2026 }).expect(200)
    ).text.split('\r\n');
    expect(lines[11]).toBe('November 2026;3000,00;-40,00;-373,45;2586,55;12,40');
    expect(lines[15]).toBe('Veränderung zum Vorjahr;1000,00;-40,00;-273,45;686,55');
    expect(lines.find((l) => l.startsWith(`${SAVINGS_CATEGORY_NAME};`))).toMatch(
      /^Sparen & Anlegen;Sparen;0,00;.*;-373,45;0,00;-373,45;-373,45;-100,00;-273,45$/,
    );

    const tx = (
      await api().get('/api/transactions/csv').query({ year: 2026, month: 11 }).expect(200)
    ).text.split('\r\n');
    expect(tx.find((l) => l.includes('Wertpapier-Sparplan'))).toMatch(
      /;-300,00;Sparen & Anlegen;Sparen$/,
    );
  });

  it('legt Kategorien vom Typ Sparen an und lehnt unbekannte Typen ab', async () => {
    const created = (
      await api()
        .post('/api/categories')
        .send({ name: 'Bausparvertrag', color: '#00796b', kind: 'savings' })
        .expect(201)
    ).body as Category;
    expect(created).toMatchObject({ kind: 'savings', isDefault: false });
    await api()
      .patch(`/api/categories/${food}`)
      .send({ kind: 'savings' })
      .expect(200)
      .expect((res) => expect((res.body as Category).kind).toBe('savings'));
    await api()
      .post('/api/categories')
      .send({ name: 'X', color: '#000000', kind: 'invest' })
      .expect(400);
  });

  it('ordnet Sparpläne und Depot-Überweisungen per Standardregel zu, Gutschriften nicht', async () => {
    const ids = insertTransactions(
      db,
      [
        { date: '2026-12-01', counterparty: 'ING', purpose: 'Sparplan ETF', amountCents: -5000 },
        {
          date: '2026-12-02',
          counterparty: 'Max Mustermann',
          purpose: 'Überweisung Depot',
          amountCents: -20000,
        },
        { date: '2026-12-03', counterparty: 'ING', purpose: 'Wertpapierertrag', amountCents: 1234 },
      ],
      'DE00DEC',
    );
    await api().post('/api/rules/reapply').expect(200);
    const kindOf = (id: number) =>
      db
        .prepare(
          'SELECT c.kind FROM transactions t JOIN categories c ON c.id = t.category_id WHERE t.id = ?',
        )
        .get(id)?.['kind'];
    expect(ids.map(kindOf)).toEqual(['savings', 'savings', 'income']);
  });
});

describe('api/transactions/csv', () => {
  beforeEach(() => {
    const food = categoryId(db, 'Lebensmittel & Einkäufe');
    insertTransactions(
      db,
      [
        {
          date: '2026-03-05',
          counterparty: '=HYPERLINK("x")',
          purpose: 'Einkauf; "Bio"\nZeile 2',
          amountCents: -123456,
          categoryId: food,
        },
        { date: '2026-04-01', counterparty: 'Arbeitgeber', amountCents: 300000 },
      ],
      'DE01',
    );
    insertTransactions(
      db,
      [{ date: '2025-12-31', counterparty: 'Silvester', amountCents: -100 }],
      'DE01',
    );
  });

  const csv = async (query: Record<string, string | number>) => {
    const res = await api().get('/api/transactions/csv').query(query).expect(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.text.startsWith('\uFEFF')).toBe(true);
    return { lines: res.text.slice(1).split('\r\n'), res };
  };

  it('exportiert die gefilterte Liste mit Semikolon, Dezimalkomma und Formelschutz', async () => {
    const { lines, res } = await csv({ year: 2026, month: 3 });
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="haushaltsbuch-buchungen-2026-03.csv"',
    );
    expect(lines[0]).toBe(
      'Buchungsdatum;Valuta;Konto;IBAN;Art;Empfänger;Verwendungszweck;Betrag;Kategorie;Kategorietyp',
    );
    expect(lines[1]).toBe(
      `05.03.2026;05.03.2026;DE01;DE01;;"'=HYPERLINK(""x"")";"Einkauf; ""Bio""\nZeile 2";` +
        '-1234,56;Lebensmittel & Einkäufe;Ausgabe',
    );
    expect(lines).toHaveLength(3); // Kopf, eine Buchung, abschließendes CRLF
  });

  it('filtert nach ganzem Jahr, Suche und Konto wie die Liste', async () => {
    const year = await csv({ year: 2026 });
    expect(year.res.headers['content-disposition']).toContain('haushaltsbuch-buchungen-2026.csv');
    expect(year.lines).toHaveLength(4);
    expect(year.lines[2]).toBe('01.04.2026;01.04.2026;DE01;DE01;;Arbeitgeber;;3000,00;;');

    const all = await csv({});
    expect(all.res.headers['content-disposition']).toContain('haushaltsbuch-buchungen.csv');
    expect(all.lines).toHaveLength(5);
    expect((await csv({ q: 'silvester' })).lines).toHaveLength(3);
    const other = accountId(db, 'DE99');
    expect((await csv({ accountId: other })).lines).toHaveLength(2);

    // Die JSON-Liste filtert ebenfalls nach ganzem Jahr
    const list = (await api().get('/api/transactions').query({ year: 2025 }).expect(200))
      .body as Transaction[];
    expect(list.map((t) => t.counterparty)).toEqual(['Silvester']);
  });

  it('validiert Filter', async () => {
    await api().get('/api/transactions/csv').query({ month: 13, year: 2026 }).expect(400);
  });
});

describe('api/accounts', () => {
  it('listet Konten mit Anzahl Auszüge und jüngstem Saldo', async () => {
    insertTransactions(db, [{ date: '2026-09-03', amountCents: -100 }], 'DE01');
    insertTransactions(db, [{ date: '2026-10-03', amountCents: -100 }], 'DE01');
    db.prepare('UPDATE statements SET closing_cents = 4200 WHERE month = 10').run();
    accountId(db, 'DE02');

    const list = (await api().get('/api/accounts').expect(200)).body as Account[];
    expect(list.map((a) => [a.iban, a.statementCount, a.balanceCents, a.balanceMonth])).toEqual([
      ['DE01', 2, 4200, '2026-10'],
      ['DE02', 0, null, null],
    ]);
  });

  it('ändert Name, Farbe, Sortierung und Einbeziehung', async () => {
    const id = accountId(db, 'DE01');
    const updated = (
      await api()
        .patch(`/api/accounts/${id}`)
        .send({ name: '  Girokonto ', color: '#00ff00', sort: 3, includeInReports: false })
        .expect(200)
    ).body as Account;
    expect(updated).toMatchObject({
      name: 'Girokonto',
      color: '#00ff00',
      sort: 3,
      includeInReports: false,
    });
    const partial = (await api().patch(`/api/accounts/${id}`).send({ name: 'Giro' }).expect(200))
      .body as Account;
    expect(partial).toMatchObject({ name: 'Giro', color: '#00ff00', includeInReports: false });
    await api().get(`/api/accounts/${id}`).expect(200, partial);
  });

  it('validiert Eingaben', async () => {
    const id = accountId(db, 'DE01');
    for (const body of [
      { name: ' ' },
      { name: 'x'.repeat(101) },
      { color: 'blau' },
      { sort: 1.5 },
      { includeInReports: 'ja' },
    ]) {
      await api().patch(`/api/accounts/${id}`).send(body).expect(400);
    }
    await api().patch('/api/accounts/999').send({ name: 'x' }).expect(404);
    await api().get('/api/accounts/999').expect(404);
    await api().get('/api/accounts/abc').expect(400);
  });
});

describe('Filter nach Konto', () => {
  let giro: number;
  let tagesgeld: number;
  let hidden: number;

  beforeEach(() => {
    const food = categoryId(db, 'Drogerie');
    insertTransactions(
      db,
      [{ date: '2026-10-02', counterparty: 'REWE', amountCents: -1000, categoryId: food }],
      'DE01',
    );
    insertTransactions(
      db,
      [{ date: '2026-10-03', counterparty: 'EDEKA', amountCents: -2000, categoryId: food }],
      'DE02',
    );
    hidden = accountId(db, 'DE03', false);
    insertTransactions(
      db,
      [{ date: '2026-10-04', counterparty: 'ALDI', amountCents: -4000, categoryId: food }],
      'DE03',
    );
    giro = accountId(db, 'DE01');
    tagesgeld = accountId(db, 'DE02');
  });

  const foodTotal = (report: MonthlyReport) =>
    report.categories.find((c) => c.name === 'Drogerie')?.totalCents;

  it('filtert Transaktionen; „Alle Konten“ ohne ausgeblendete Konten', async () => {
    const all = (await api().get('/api/transactions').expect(200)).body as Transaction[];
    expect(all.map((t) => [t.counterparty, t.accountId])).toEqual([
      ['REWE', giro],
      ['EDEKA', tagesgeld],
    ]);
    const one = (await api().get(`/api/transactions?accountId=${tagesgeld}`).expect(200))
      .body as Transaction[];
    expect(one.map((t) => t.counterparty)).toEqual(['EDEKA']);
    const explicit = (await api().get(`/api/transactions?accountId=${hidden}`).expect(200))
      .body as Transaction[];
    expect(explicit.map((t) => t.counterparty)).toEqual(['ALDI']);
    await api().get('/api/transactions?accountId=0').expect(400);
  });

  it('filtert Monatsübersicht und Trend', async () => {
    const all = (await api().get('/api/reports/monthly?year=2026&month=10').expect(200))
      .body as MonthlyReport;
    expect(foodTotal(all)).toBe(-3000);
    expect(all.expenseCents).toBe(-3000);

    const one = (
      await api().get(`/api/reports/monthly?year=2026&month=10&accountId=${giro}`).expect(200)
    ).body as MonthlyReport;
    expect(foodTotal(one)).toBe(-1000);

    const hiddenReport = (
      await api().get(`/api/reports/monthly?year=2026&month=10&accountId=${hidden}`).expect(200)
    ).body as MonthlyReport;
    expect(foodTotal(hiddenReport)).toBe(-4000);

    const trend = (
      await api()
        .get(`/api/reports/trend?from=2026-10&to=2026-10&accountId=${tagesgeld}`)
        .expect(200)
    ).body as TrendReport;
    expect(trend.months[0]!.totals).toEqual([
      { categoryId: categoryId(db, 'Drogerie'), totalCents: -2000 },
    ]);
    await api().get('/api/reports/monthly?year=2026&month=10&accountId=x').expect(400);
  });

  it('liefert Kontostände zum Monatsende mit Summe', async () => {
    const setClosing = (iban: string, year: number, month: number, cents: number) =>
      db
        .prepare(
          `UPDATE statements SET closing_cents = ?
            WHERE account_id = (SELECT id FROM accounts WHERE iban = ?) AND year = ? AND month = ?`,
        )
        .run(cents, iban, year, month);
    insertTransactions(db, [{ date: '2026-09-02', amountCents: -1 }], 'DE01');
    setClosing('DE01', 2026, 9, 50000);
    setClosing('DE01', 2026, 10, 70000);
    setClosing('DE02', 2026, 10, 30000);
    setClosing('DE03', 2026, 10, 99999);
    insertTransactions(db, [{ date: '2026-11-02', amountCents: -1 }], 'DE02');
    setClosing('DE02', 2026, 11, 12345);

    const october = (await api().get('/api/reports/monthly?year=2026&month=10').expect(200))
      .body as MonthlyReport;
    expect(october.accountBalances).toEqual([
      { accountId: giro, name: 'DE01', color: '#2196f3', balanceCents: 70000, asOf: '2026-10' },
      {
        accountId: tagesgeld,
        name: 'DE02',
        color: '#2196f3',
        balanceCents: 30000,
        asOf: '2026-10',
      },
    ]);
    expect(october.totalBalanceCents).toBe(100000);

    // November: Giro hat keinen neueren Auszug → Stand Oktober
    const november = (await api().get('/api/reports/monthly?year=2026&month=11').expect(200))
      .body as MonthlyReport;
    expect(november.accountBalances.map((b) => [b.balanceCents, b.asOf])).toEqual([
      [70000, '2026-10'],
      [12345, '2026-11'],
    ]);

    const september = (
      await api().get(`/api/reports/monthly?year=2026&month=9&accountId=${giro}`).expect(200)
    ).body as MonthlyReport;
    expect(september.accountBalances.map((b) => b.balanceCents)).toEqual([50000]);
    expect(september.totalBalanceCents).toBe(50000);

    const hiddenOnly = (
      await api().get(`/api/reports/monthly?year=2026&month=10&accountId=${hidden}`).expect(200)
    ).body as MonthlyReport;
    expect(hiddenOnly.totalBalanceCents).toBe(99999);

    const before = (await api().get('/api/reports/monthly?year=2026&month=8').expect(200))
      .body as MonthlyReport;
    expect(before.accountBalances).toEqual([]);
    expect(before.totalBalanceCents).toBeNull();
  });
});

describe('api/settings', () => {
  const DEFAULTS: AppSettings = { initialMonth: 'current', defaultAccountId: null };

  it('liefert Standardwerte und speichert den Monat beim Öffnen', async () => {
    await api().get('/api/settings').expect(200, DEFAULTS);

    const saved = (await api().put('/api/settings').send({ initialMonth: 'previous' }).expect(200))
      .body as AppSettings;
    expect(saved).toEqual({ ...DEFAULTS, initialMonth: 'previous' });
    await api()
      .get('/api/settings')
      .expect(200, { ...DEFAULTS, initialMonth: 'previous' });

    // Leeres Objekt ändert nichts
    await api()
      .put('/api/settings')
      .send({})
      .expect(200, { ...DEFAULTS, initialMonth: 'previous' });
    await api().put('/api/settings').send({ initialMonth: 'current' }).expect(200);
    await api().get('/api/settings').expect(200, DEFAULTS);
  });

  it.each([
    [{ initialMonth: 'last' }, /initialMonth/],
    [{ initialMonth: null }, /initialMonth/],
    [{ defaultAccount: 1 }, /Unbekannte Einstellung defaultAccount/],
    [{ defaultAccountId: 0 }, /defaultAccountId/],
    [{ defaultAccountId: '1' }, /defaultAccountId/],
    [{ defaultAccountId: 1.5 }, /defaultAccountId/],
    [{ defaultAccountId: 999 }, /Standardkonto nicht gefunden/],
    [[], /Objekt/],
  ])('lehnt ungültige Eingaben ab: %j', async (body, message) => {
    const res = await api().put('/api/settings').send(body).expect(400);
    expect(res.body.error).toMatch(message);
    await api().get('/api/settings').expect(200, DEFAULTS);
  });

  it('speichert das Standardkonto und setzt es mit null zurück', async () => {
    const giro = accountId(db, 'DE00GIRO');
    const hidden = accountId(db, 'DE00SPAR', false);
    await api()
      .put('/api/settings')
      .send({ defaultAccountId: giro })
      .expect(200, {
        ...DEFAULTS,
        defaultAccountId: giro,
      });
    // Auch ein Konto, das nicht in „Alle Konten“ einfließt, kann Standard sein
    await api().put('/api/settings').send({ defaultAccountId: hidden }).expect(200);
    await api()
      .get('/api/settings')
      .expect(200, { ...DEFAULTS, defaultAccountId: hidden });
    // Andere Einstellungen bleiben unberührt
    await api().put('/api/settings').send({ initialMonth: 'previous' }).expect(200, {
      initialMonth: 'previous',
      defaultAccountId: hidden,
    });
    await api().put('/api/settings').send({ defaultAccountId: null }).expect(200, {
      initialMonth: 'previous',
      defaultAccountId: null,
    });
  });

  it('fällt auf kein Standardkonto zurück, wenn das Konto gelöscht wird', async () => {
    const giro = accountId(db, 'DE00GIRO');
    const spar = accountId(db, 'DE00SPAR');
    await api().put('/api/settings').send({ defaultAccountId: spar }).expect(200);
    await api().delete(`/api/accounts/${giro}`).expect(204);
    await api()
      .get('/api/settings')
      .expect(200, { ...DEFAULTS, defaultAccountId: spar });

    await api().delete(`/api/accounts/${spar}`).expect(204);
    await api().get('/api/settings').expect(200, DEFAULTS);
    // Ein neues Konto mit derselben ID erbt den Standard nicht
    expect(
      db.prepare(`SELECT 1 FROM settings WHERE key = 'defaultAccountId'`).get(),
    ).toBeUndefined();
  });

  it('ignoriert ein gespeichertes Standardkonto, das es nicht mehr gibt', async () => {
    db.exec(`INSERT INTO settings (key, value) VALUES ('defaultAccountId', '4711')`);
    await api().get('/api/settings').expect(200, DEFAULTS);
  });

  it('ignoriert ungültige oder unbekannte gespeicherte Werte', async () => {
    db.exec(`INSERT INTO settings (key, value) VALUES ('initialMonth', '"last"'), ('alt', '1')`);
    await api().get('/api/settings').expect(200, DEFAULTS);
    db.exec(`UPDATE settings SET value = 'kein json' WHERE key = 'initialMonth'`);
    await api().get('/api/settings').expect(200, DEFAULTS);
  });
});
