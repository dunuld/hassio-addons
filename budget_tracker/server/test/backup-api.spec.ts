import { readFileSync } from 'node:fs';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  Account,
  Backup,
  BackupImportResult,
  Category,
  ImportResult,
  Rule,
  Transaction,
} from '../../shared/api-types.js';
import { assignmentKey, keyedTransactions, purposeHash } from '../src/assignment-key.js';
import { createApp } from '../src/app.js';
import { openDatabase, type Database } from '../src/db/database.js';
import { DEFAULT_CATEGORY_NAME, DEFAULT_INCOME_CATEGORY_NAME } from '../src/db/seed.js';
import { BACKUP_FORMAT, parseBackup } from '../src/services/backup.service.js';
import { SYNTHETIC_ING_PDF } from './fixtures.js';
import { categoryId, insertTransactions } from './helpers.js';

const fixture = readFileSync(SYNTHETIC_ING_PDF);
const IBAN = 'DE58500105175435728801';

const dbs: Database[] = [];
let db: Database;
let app: ReturnType<typeof createApp>;

function freshApp(): { db: Database; app: ReturnType<typeof createApp> } {
  const database = openDatabase(':memory:');
  dbs.push(database);
  return { db: database, app: createApp(database, { version: '9.9.9' }) };
}

beforeEach(() => {
  ({ db, app } = freshApp());
});
afterEach(() => dbs.splice(0).forEach((d) => d.close()));

const upload = (target = app) =>
  request(target)
    .post('/api/statements')
    .attach('file', fixture, { filename: 'auszug.pdf', contentType: 'application/pdf' });

const emptyBackup = (overrides: Partial<Backup> = {}): Backup => ({
  format: BACKUP_FORMAT,
  version: 1,
  exportedAt: '2026-12-01T00:00:00.000Z',
  appVersion: '1.5.0',
  categories: [],
  rules: [],
  accounts: [],
  assignments: [],
  ...overrides,
});

const importBackup = (backup: unknown, mode = 'merge', target = app) =>
  request(target).post('/api/backup/import').send({ mode, backup });

/** Richtet eine „gepflegte“ Datenbank ein: Auszug, eigene Kategorie, Regel, Konto, Zuordnung. */
async function prepareCustomized(): Promise<{ manual: Transaction; hobbyId: number }> {
  const { statement } = (await upload().expect(201)).body as ImportResult;
  await request(app)
    .patch(`/api/accounts/${statement.accountId}`)
    .send({ name: 'Girokonto', color: '#123456', sort: 3, includeInReports: false })
    .expect(200);
  const hobby = (
    await request(app)
      .post('/api/categories')
      .send({ name: 'Hobby', color: '#abcdef', kind: 'expense', sort: 5 })
      .expect(201)
  ).body as Category;
  await request(app)
    .post('/api/rules')
    .send({ categoryId: hobby.id, field: 'purpose', matchType: 'regex', pattern: '^MODELLBAU' })
    .expect(201);
  const txs = (await request(app).get(`/api/transactions?accountId=${statement.accountId}`))
    .body as Transaction[];
  const target = txs.find((t) => t.amountCents < 0)!;
  const manual = (
    await request(app).patch(`/api/transactions/${target.id}`).send({ categoryId: hobby.id })
  ).body.transaction as Transaction;
  return { manual, hobbyId: hobby.id };
}

describe('Schlüssel manueller Zuordnungen', () => {
  it('ignoriert Leerraum sowie Groß-/Kleinschreibung und nummeriert gleiche Buchungen', () => {
    expect(purposeHash('Miete  Oktober ')).toBe(purposeHash('miete oktober'));
    expect(purposeHash('Miete Oktober')).toMatch(/^[0-9a-f]{16}$/);
    const parts = {
      iban: 'de58 5001',
      bookingDate: '2026-10-01',
      amountCents: -500,
      counterparty: ' Bäcker  Meier',
      purposeHash: 'ABCDEF0123456789',
      occurrence: 0,
    };
    expect(assignmentKey(parts)).toBe(
      assignmentKey({
        ...parts,
        iban: 'DE585001',
        counterparty: 'BÄCKER MEIER',
        purposeHash: 'abcdef0123456789',
      }),
    );
    expect(assignmentKey(parts)).not.toBe(assignmentKey({ ...parts, occurrence: 1 }));

    const tx = {
      date: '2026-10-02',
      counterparty: 'Bäcker',
      purpose: 'Brötchen',
      amountCents: -350,
    };
    insertTransactions(db, [tx, tx, { ...tx, amountCents: -400 }]);
    const keyed = keyedTransactions(db);
    expect(keyed.map((k) => k.occurrence)).toEqual([0, 1, 0]);
    expect(new Set(keyed.map((k) => k.key)).size).toBe(3);
  });
});

describe('GET api/backup', () => {
  it('exportiert Kategorien, Regeln, Konten und manuelle Zuordnungen', async () => {
    const { manual } = await prepareCustomized();
    const res = await request(app).get('/api/backup').expect(200);
    expect(res.headers['content-disposition']).toMatch(
      /attachment; filename="haushaltsbuch-datensicherung-\d{4}-\d{2}-\d{2}\.json"/,
    );
    const backup = res.body as Backup;

    expect(backup).toMatchObject({ format: BACKUP_FORMAT, version: 1, appVersion: '9.9.9' });
    expect(backup.categories).toContainEqual({
      name: 'Hobby',
      color: '#abcdef',
      kind: 'expense',
      sort: 5,
      isDefault: false,
      budgetCents: null,
    });
    expect(
      backup.categories
        .filter((c) => c.isDefault)
        .map((c) => c.name)
        .sort(),
    ).toEqual([DEFAULT_INCOME_CATEGORY_NAME, DEFAULT_CATEGORY_NAME]);
    expect(backup.rules).toContainEqual({
      category: 'Hobby',
      field: 'purpose',
      matchType: 'regex',
      pattern: '^MODELLBAU',
      priority: 100,
      direction: 'any',
      minCents: null,
      maxCents: null,
    });
    expect(backup.accounts).toEqual([
      {
        iban: IBAN,
        bank: 'ING',
        name: 'Girokonto',
        color: '#123456',
        sort: 3,
        includeInReports: false,
      },
    ]);
    expect(backup.assignments).toEqual([
      {
        iban: IBAN,
        bookingDate: manual.bookingDate,
        amountCents: manual.amountCents,
        counterparty: manual.counterparty.trim(),
        purposeHash: purposeHash(manual.purpose),
        occurrence: 0,
        category: 'Hobby',
      },
    ]);
    // Die Sicherung ist mit sich selbst kompatibel.
    expect(parseBackup(backup).assignments).toEqual(backup.assignments);
  });
});

describe('Wiederherstellung nach Neuanlage der Datenbank', () => {
  it('merkt Zuordnungen vor und wendet sie beim nächsten PDF-Import an', async () => {
    const { manual } = await prepareCustomized();
    const backup = (await request(app).get('/api/backup').expect(200)).body as Backup;

    const fresh = freshApp();
    const result = (await importBackup(backup, 'merge', fresh.app).expect(200))
      .body as BackupImportResult;
    expect(result).toMatchObject({
      categoriesCreated: 1,
      rulesCreated: 1,
      accountsCreated: 1,
      accountsUpdated: 0,
      assignmentsApplied: 0,
      assignmentsPending: 1,
      assignmentsSkipped: 0,
      warnings: [],
    });
    await request(fresh.app).get('/api/backup/status').expect(200, { pendingAssignments: 1 });
    // Noch nicht zugeordnete Zuordnungen bleiben in einer erneuten Sicherung erhalten.
    const again = (await request(fresh.app).get('/api/backup').expect(200)).body as Backup;
    expect(again.assignments).toEqual(backup.assignments);

    const imported = (await upload(fresh.app).expect(201)).body as ImportResult;
    expect(imported.accountCreated).toBe(false);
    expect(imported.restoredCount).toBe(1);
    expect(imported.statement.accountName).toBe('Girokonto');
    await request(fresh.app).get('/api/backup/status').expect(200, { pendingAssignments: 0 });

    const hobbyId = categoryId(fresh.db, 'Hobby');
    const txs = (
      await request(fresh.app).get(`/api/transactions?accountId=${imported.statement.accountId}`)
    ).body as Transaction[];
    const restored = txs.filter((t) => t.categorySource === 'manual');
    expect(restored).toHaveLength(1);
    expect(restored[0]).toMatchObject({
      bookingDate: manual.bookingDate,
      amountCents: manual.amountCents,
      counterparty: manual.counterparty,
      categoryId: hobbyId,
    });

    const accounts = (await request(fresh.app).get('/api/accounts')).body as Account[];
    expect(accounts).toMatchObject([
      { iban: IBAN, name: 'Girokonto', color: '#123456', sort: 3, includeInReports: false },
    ]);
  });

  it('wendet Zuordnungen direkt an, wenn die Auszüge bereits neu importiert sind', async () => {
    const { manual } = await prepareCustomized();
    const backup = (await request(app).get('/api/backup').expect(200)).body as Backup;

    const fresh = freshApp();
    await upload(fresh.app).expect(201);
    const result = (await importBackup(backup, 'merge', fresh.app).expect(200))
      .body as BackupImportResult;
    expect(result).toMatchObject({
      accountsCreated: 0,
      accountsUpdated: 1,
      assignmentsApplied: 1,
      assignmentsPending: 0,
    });
    const row = fresh.db
      .prepare(
        "SELECT category_id, category_source FROM transactions WHERE category_source = 'manual'",
      )
      .all();
    expect(row).toEqual([
      { category_id: categoryId(fresh.db, 'Hobby'), category_source: 'manual' },
    ]);
    expect(fresh.db.prepare('SELECT COUNT(*) AS n FROM pending_assignments').get()?.['n']).toBe(0);
    expect(manual.categorySource).toBe('manual');
  });

  it('wendet importierte Regeln anschließend auf vorhandene Buchungen an', async () => {
    insertTransactions(db, [
      {
        date: '2026-10-05',
        counterparty: 'Laden',
        purpose: 'MODELLBAU Bausatz',
        amountCents: -990,
      },
    ]);
    const backup = emptyBackup({
      categories: [{ name: 'Hobby', color: '#abcdef', kind: 'expense', sort: 5, isDefault: false }],
      rules: [
        {
          category: 'Hobby',
          field: 'purpose',
          matchType: 'regex',
          pattern: '^modellbau',
          priority: 5,
        },
      ],
    });
    const result = (await importBackup(backup).expect(200)).body as BackupImportResult;
    expect(result.reapplied).toBe(1);
    expect(db.prepare('SELECT category_id FROM transactions').get()?.['category_id']).toBe(
      categoryId(db, 'Hobby'),
    );
  });
});

describe('POST api/backup/import – Kategorien und Regeln', () => {
  const backup = emptyBackup({
    categories: [
      {
        name: 'lebensmittel & einkäufe',
        color: '#000000',
        kind: 'expense',
        sort: 1,
        isDefault: false,
      },
      { name: 'Reisen', color: '#111111', kind: 'expense', sort: 2, isDefault: false },
      { name: 'Rest', color: '#222222', kind: 'expense', sort: 99, isDefault: true },
    ],
    rules: [
      {
        category: 'Reisen',
        field: 'any',
        matchType: 'contains',
        pattern: 'LUFTHANSA',
        priority: 40,
      },
      {
        category: 'Lebensmittel & Einkäufe',
        field: 'any',
        matchType: 'contains',
        pattern: 'rewe',
        priority: 50,
      },
    ],
  });

  it('führt zusammen: vorhandene Kategorien aktualisieren, fehlende Regeln ergänzen', async () => {
    const before = (await request(app).get('/api/categories')).body as Category[];
    const rulesBefore = (await request(app).get('/api/rules')).body as Rule[];

    const result = (await importBackup(backup).expect(200)).body as BackupImportResult;
    expect(result).toMatchObject({
      categoriesCreated: 1,
      categoriesUpdated: 2,
      categoriesDeleted: 0,
      rulesCreated: 1, // REWE existiert bereits (ohne Beachtung der Groß-/Kleinschreibung)
      rulesDeleted: 0,
    });

    const after = (await request(app).get('/api/categories')).body as Category[];
    expect(after).toHaveLength(before.length + 1);
    expect(after.find((c) => c.name === 'Lebensmittel & Einkäufe')).toMatchObject({
      color: '#000000',
      sort: 1,
    });
    // Die Standardkategorie übernimmt Name und Farbe aus der Sicherung.
    expect(after.find((c) => c.isDefault && c.kind === 'expense')).toMatchObject({
      name: 'Rest',
      color: '#222222',
    });
    // Die Sicherung enthält keine Einnahmen-Standardkategorie → bleibt unverändert.
    expect(after.find((c) => c.isDefault && c.kind === 'income')).toMatchObject({
      name: DEFAULT_INCOME_CATEGORY_NAME,
    });
    const rulesAfter = (await request(app).get('/api/rules')).body as Rule[];
    expect(rulesAfter).toHaveLength(rulesBefore.length + 1);
  });

  it('ersetzt: übrige Kategorien und alle bisherigen Regeln werden gelöscht', async () => {
    const [manualId] = insertTransactions(db, [
      {
        date: '2026-10-01',
        counterparty: 'Netflix',
        amountCents: -1299,
        categoryId: categoryId(db, 'Streaming & Abos'),
        source: 'manual',
      },
    ]);
    const result = (await importBackup(backup, 'replace').expect(200)).body as BackupImportResult;
    expect(result.categoriesDeleted).toBeGreaterThan(5);
    expect(result.rulesDeleted).toBeGreaterThan(10);
    expect(result.rulesCreated).toBe(2);

    const names = ((await request(app).get('/api/categories')).body as Category[]).map(
      (c) => c.name,
    );
    // Standardkategorien bleiben immer erhalten.
    expect(names.sort()).toEqual([
      'Lebensmittel & Einkäufe',
      'Reisen',
      'Rest',
      DEFAULT_INCOME_CATEGORY_NAME,
    ]);
    expect((await request(app).get('/api/rules')).body).toHaveLength(2);
    // Buchungen gelöschter Kategorien fallen auf die Standardkategorie zurück.
    const tx = db.prepare('SELECT category_id FROM transactions WHERE id = ?').get(manualId!);
    expect(tx?.['category_id']).toBe(categoryId(db, 'Rest'));
  });

  it('behält den Namen der Standardkategorie, wenn er schon vergeben ist', async () => {
    const result = (
      await importBackup(
        emptyBackup({
          categories: [
            { name: 'Drogerie', color: '#333333', kind: 'expense', sort: 1, isDefault: true },
          ],
        }),
      ).expect(200)
    ).body as BackupImportResult;
    expect(result.warnings).toEqual([expect.stringContaining('heißt weiterhin „Sonstiges“')]);
    const categories = (await request(app).get('/api/categories')).body as Category[];
    expect(categories.find((c) => c.isDefault && c.kind === 'expense')).toMatchObject({
      name: DEFAULT_CATEGORY_NAME,
      color: '#333333',
    });
  });

  it('bildet die Standardkategorien je Typ ab', async () => {
    const result = (
      await importBackup(
        emptyBackup({
          categories: [
            { name: 'Rest', color: '#222222', kind: 'expense', sort: 98, isDefault: true },
            { name: 'Zufluss', color: '#444444', kind: 'income', sort: 99, isDefault: true },
          ],
        }),
      ).expect(200)
    ).body as BackupImportResult;
    expect(result).toMatchObject({ categoriesCreated: 0, categoriesUpdated: 2, warnings: [] });
    const defaults = ((await request(app).get('/api/categories')).body as Category[]).filter(
      (c) => c.isDefault,
    );
    expect(defaults).toHaveLength(2);
    expect(defaults.find((c) => c.kind === 'expense')).toMatchObject({ name: 'Rest' });
    expect(defaults.find((c) => c.kind === 'income')).toMatchObject({
      name: 'Zufluss',
      color: '#444444',
    });
  });

  it('stellt Kategorien vom Typ Sparen wieder her (ohne Fallback-Kennzeichen)', async () => {
    const result = (
      await importBackup(
        emptyBackup({
          categories: [
            { name: 'Bausparen', color: '#00796b', kind: 'savings', sort: 7, isDefault: true },
          ],
        }),
      ).expect(200)
    ).body as BackupImportResult;
    expect(result).toMatchObject({ categoriesCreated: 1, warnings: [] });
    const categories = (await request(app).get('/api/categories')).body as Category[];
    expect(categories.find((c) => c.name === 'Bausparen')).toMatchObject({
      kind: 'savings',
      isDefault: false,
    });
    const exported = (await request(app).get('/api/backup').expect(200)).body as Backup;
    expect(exported.categories.find((c) => c.name === 'Bausparen')?.kind).toBe('savings');
  });

  it('ändert den Typ einer Standardkategorie nicht', async () => {
    const result = (
      await importBackup(
        emptyBackup({
          categories: [
            {
              name: DEFAULT_INCOME_CATEGORY_NAME,
              color: '#555555',
              kind: 'expense',
              sort: 1,
              isDefault: false,
            },
          ],
        }),
      ).expect(200)
    ).body as BackupImportResult;
    expect(result.warnings).toEqual([expect.stringContaining('behält ihren Typ')]);
    const categories = (await request(app).get('/api/categories')).body as Category[];
    expect(categories.find((c) => c.name === DEFAULT_INCOME_CATEGORY_NAME)).toMatchObject({
      kind: 'income',
      isDefault: true,
      color: '#555555',
    });
  });

  it('überspringt Regeln und Zuordnungen mit unbekannter Kategorie', async () => {
    const result = (
      await importBackup(
        emptyBackup({
          rules: [
            {
              category: 'Gibt es nicht',
              field: 'any',
              matchType: 'contains',
              pattern: 'X',
              priority: 1,
            },
          ],
          assignments: [
            {
              iban: IBAN,
              bookingDate: '2026-10-01',
              amountCents: -100,
              counterparty: 'X',
              purposeHash: purposeHash(''),
              occurrence: 0,
              category: 'Gibt es nicht',
            },
          ],
        }),
      ).expect(200)
    ).body as BackupImportResult;
    expect(result).toMatchObject({ rulesCreated: 0, assignmentsSkipped: 1, assignmentsPending: 0 });
    expect(result.warnings).toHaveLength(2);
  });
});

describe('Datensicherung – Bedingungen von Regeln (#68)', () => {
  const ruleBase = {
    category: 'Lebensmittel & Einkäufe',
    field: 'counterparty' as const,
    matchType: 'contains' as const,
    pattern: 'ARBEITGEBER',
    priority: 20,
  };

  it('exportiert Richtung und Betragsbereich und stellt sie wieder her', async () => {
    const cat = categoryId(db, 'Lebensmittel & Einkäufe');
    await request(app)
      .post('/api/rules')
      .send({
        categoryId: cat,
        field: 'counterparty',
        pattern: 'ARBEITGEBER',
        priority: 20,
        direction: 'out',
        minCents: 100,
        maxCents: 1500,
      })
      .expect(201);
    const backup = (await request(app).get('/api/backup').expect(200)).body as Backup;
    expect(backup.rules).toContainEqual({
      ...ruleBase,
      direction: 'out',
      minCents: 100,
      maxCents: 1500,
    });

    const fresh = freshApp();
    await importBackup(backup, 'replace', fresh.app).expect(200);
    const rules = (await request(fresh.app).get('/api/rules')).body as Rule[];
    expect(rules.find((r) => r.pattern === 'ARBEITGEBER')).toMatchObject({
      direction: 'out',
      minCents: 100,
      maxCents: 1500,
    });
  });

  it('importiert ältere Sicherungen ohne Bedingungen (gelten immer)', async () => {
    const result = (
      await importBackup(emptyBackup({ appVersion: '1.5.0', rules: [ruleBase] })).expect(200)
    ).body as BackupImportResult;
    expect(result.rulesCreated).toBe(1);
    const rules = (await request(app).get('/api/rules')).body as Rule[];
    expect(rules.find((r) => r.pattern === 'ARBEITGEBER')).toMatchObject({
      direction: 'any',
      minCents: null,
      maxCents: null,
    });
    // Erneuter Import derselben alten Sicherung legt die Regel nicht doppelt an.
    const again = (await importBackup(emptyBackup({ rules: [ruleBase] })).expect(200))
      .body as BackupImportResult;
    expect(again.rulesCreated).toBe(0);
  });

  it('unterscheidet beim Zusammenführen Regeln mit unterschiedlichen Bedingungen', async () => {
    const result = (
      await importBackup(
        emptyBackup({
          rules: [
            { ...ruleBase, direction: 'in' },
            { ...ruleBase, direction: 'out', maxCents: 1000 },
            { ...ruleBase, direction: 'out', maxCents: 1000 },
          ],
        }),
      ).expect(200)
    ).body as BackupImportResult;
    expect(result.rulesCreated).toBe(2);
  });
});

describe('POST api/backup/import – Validierung', () => {
  it.each([
    ['keine Sicherung', { foo: 1 }, 'keine Datensicherung'],
    ['falsche Version', emptyBackup({ version: 2 as 1 }), 'Version'],
    ['fehlende Liste', { ...emptyBackup(), rules: undefined }, '„rules“'],
    [
      'ungültige Farbe',
      emptyBackup({
        categories: [{ name: 'A', color: 'rot', kind: 'expense', sort: 1, isDefault: false }],
      }),
      'categories[0].color',
    ],
    [
      'doppelte Kategorie',
      emptyBackup({
        categories: [
          { name: 'A', color: '#000000', kind: 'expense', sort: 1, isDefault: false },
          { name: 'a', color: '#000000', kind: 'expense', sort: 2, isDefault: false },
        ],
      }),
      'doppelt',
    ],
    [
      'zwei Standardkategorien desselben Typs',
      emptyBackup({
        categories: [
          { name: 'A', color: '#000000', kind: 'expense', sort: 1, isDefault: true },
          { name: 'B', color: '#000000', kind: 'expense', sort: 2, isDefault: true },
        ],
      }),
      'Standardkategorie',
    ],
    [
      'ungültiges Regex',
      emptyBackup({
        rules: [{ category: 'A', field: 'any', matchType: 'regex', pattern: '(', priority: 1 }],
      }),
      'Regex',
    ],
    [
      'ungültige Zuordnung',
      emptyBackup({ assignments: [{ iban: IBAN } as never] }),
      'assignments[0].bookingDate',
    ],
    ['Eintrag ist kein Objekt', emptyBackup({ accounts: [42 as never] }), 'accounts[0]'],
    [
      'ungültige Richtung',
      emptyBackup({
        rules: [
          {
            category: 'A',
            field: 'any',
            matchType: 'contains',
            pattern: 'X',
            priority: 1,
            direction: 'rein' as never,
          },
        ],
      }),
      'rules[0].direction',
    ],
    [
      'negative Betragsgrenze',
      emptyBackup({
        rules: [
          {
            category: 'A',
            field: 'any',
            matchType: 'contains',
            pattern: 'X',
            priority: 1,
            minCents: -1,
          },
        ],
      }),
      'rules[0].minCents',
    ],
    [
      'vertauschte Betragsgrenzen',
      emptyBackup({
        rules: [
          {
            category: 'A',
            field: 'any',
            matchType: 'contains',
            pattern: 'X',
            priority: 1,
            minCents: 500,
            maxCents: 100,
          },
        ],
      }),
      'größer als maxCents',
    ],
  ])('lehnt %s mit 400 ab', async (_label, backup, message) => {
    const res = await importBackup(backup).expect(400);
    expect(res.body.error).toContain(message);
  });

  it('lehnt einen ungültigen Modus ab und ändert nichts', async () => {
    const res = await importBackup(emptyBackup(), 'alles').expect(400);
    expect(res.body.error).toContain('Modus');
  });

  it('lehnt zu lange Kontonamen ab', async () => {
    const res = await importBackup(
      emptyBackup({
        accounts: [
          {
            iban: IBAN,
            bank: 'ING',
            name: 'x'.repeat(101),
            color: '#000000',
            sort: 0,
            includeInReports: true,
          },
        ],
      }),
    ).expect(400);
    expect(res.body.error).toContain('zu lang');
  });
});

describe('api/backup/pending', () => {
  it('verwirft vorgemerkte Zuordnungen', async () => {
    await importBackup(
      emptyBackup({
        assignments: [
          {
            iban: IBAN,
            bookingDate: '2026-10-01',
            amountCents: -100,
            counterparty: 'X',
            purposeHash: purposeHash(''),
            occurrence: 0,
            category: DEFAULT_CATEGORY_NAME,
          },
        ],
      }),
    ).expect(200);
    await request(app).get('/api/backup/status').expect(200, { pendingAssignments: 1 });
    await request(app).delete('/api/backup/pending').expect(204);
    await request(app).get('/api/backup/status').expect(200, { pendingAssignments: 0 });
  });
});
