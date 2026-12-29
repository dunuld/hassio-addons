import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import type { Rule } from '../../shared/api-types.js';
import { createApp, HEALTH_PATH, ipFilter, normalizeIp } from '../src/app.js';
import { INGRESS_PROXY_IP, loadConfig } from '../src/config.js';
import { openDatabase, SCHEMA_VERSION, type Database } from '../src/db/database.js';
import {
  DEFAULT_CATEGORY_NAME,
  DEFAULT_INCOME_CATEGORY_NAME,
  SAVINGS_CATEGORY_NAME,
  SAVINGS_SEEDED_KEY,
  SEED_CATEGORIES,
} from '../src/db/seed.js';
import { accountId, insertTransactions } from './helpers.js';

const tempDirs: string[] = [];
const openDbs: Database[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'budget-test-'));
  tempDirs.push(dir);
  return dir;
}

function memoryDb(): Database {
  const db = openDatabase(':memory:');
  openDbs.push(db);
  return db;
}

afterEach(() => {
  openDbs.splice(0).forEach((db) => db.isOpen && db.close());
  tempDirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

describe('Datenbank', () => {
  it('legt Schema und Seed-Kategorien inkl. Regeln an', () => {
    const db = memoryDb();
    const names = db
      .prepare('SELECT name FROM categories ORDER BY sort')
      .all()
      .map((r) => r['name']);
    expect(names).toEqual(SEED_CATEGORIES.map((c) => c.name));
    expect(names).toContain('Streaming & Abos');

    const ruleCount = Number(db.prepare('SELECT COUNT(*) AS n FROM rules').get()?.['n']);
    expect(ruleCount).toBe(SEED_CATEGORIES.reduce((sum, c) => sum + c.rules.length, 0));

    const netflix = db
      .prepare(
        `SELECT c.name FROM rules r JOIN categories c ON c.id = r.category_id WHERE r.pattern = 'NETFLIX'`,
      )
      .get();
    expect(netflix?.['name']).toBe('Streaming & Abos');

    const defaults = db
      .prepare('SELECT name, kind FROM categories WHERE is_default = 1 ORDER BY kind')
      .all();
    expect(defaults).toEqual([
      { name: DEFAULT_CATEGORY_NAME, kind: 'expense' },
      { name: DEFAULT_INCOME_CATEGORY_NAME, kind: 'income' },
    ]);
    expect(db.prepare('PRAGMA user_version').get()?.['user_version']).toBe(SCHEMA_VERSION);
    expect(db.prepare('PRAGMA foreign_keys').get()?.['foreign_keys']).toBe(1);
  });

  it('alle Seed-Regex-Muster sind gültig', () => {
    const db = memoryDb();
    const patterns = db.prepare(`SELECT pattern FROM rules WHERE match_type = 'regex'`).all();
    expect(patterns.length).toBeGreaterThan(0);
    for (const { pattern } of patterns)
      expect(() => new RegExp(String(pattern), 'i')).not.toThrow();
    expect(
      new RegExp(
        String(patterns.find((p) => p['pattern'] === '\\bESSO\\b')?.['pattern']),
        'i',
      ).test('Espresso Bar'),
    ).toBe(false);
  });

  it('seedet nur einmal und behält Änderungen bei erneutem Öffnen', () => {
    const file = join(tempDir(), 'nested', 'budget.db');
    let db = openDatabase(file);
    db.prepare(`DELETE FROM categories WHERE name = 'Drogerie'`).run();
    db.close();

    db = openDatabase(file);
    openDbs.push(db);
    const drogerie = db.prepare(`SELECT id FROM categories WHERE name = 'Drogerie'`).get();
    expect(drogerie).toBeUndefined();
    expect(Number(db.prepare('SELECT COUNT(*) AS n FROM categories').get()?.['n'])).toBe(
      SEED_CATEGORIES.length - 1,
    );
  });

  it('ergänzt additive Tabellen in einer bestehenden Datenbank ohne Datenverlust', () => {
    const file = join(tempDir(), 'budget.db');
    let db = openDatabase(file);
    insertTransactions(db, [{ date: '2026-10-01', amountCents: -100 }]);
    // Stand vor 1.5.0: Tabelle für vorgemerkte Zuordnungen fehlt noch
    db.exec('DROP TABLE pending_assignments');
    db.close();

    db = openDatabase(file);
    openDbs.push(db);
    expect(Number(db.prepare('SELECT COUNT(*) AS n FROM transactions').get()?.['n'])).toBe(1);
    expect(Number(db.prepare('SELECT COUNT(*) AS n FROM pending_assignments').get()?.['n'])).toBe(
      0,
    );
    expect(db.prepare('PRAGMA user_version').get()?.['user_version']).toBe(SCHEMA_VERSION);
  });

  it('ergänzt die Bedingungen der Regeln in einer Datenbank bis 1.5.0 ohne Datenverlust', async () => {
    const file = join(tempDir(), 'budget.db');
    let db = openDatabase(file);
    insertTransactions(db, [{ date: '2026-10-01', counterparty: 'REWE', amountCents: -100 }]);
    const ruleCount = Number(db.prepare('SELECT COUNT(*) AS n FROM rules').get()?.['n']);
    // Stand bis 1.5.0: Tabelle rules ohne Richtung und Betragsbereich
    for (const column of ['direction', 'min_cents', 'max_cents'])
      db.exec(`ALTER TABLE rules DROP COLUMN ${column}`);
    db.close();

    db = openDatabase(file);
    openDbs.push(db);
    expect(Number(db.prepare('SELECT COUNT(*) AS n FROM rules').get()?.['n'])).toBe(ruleCount);
    expect(Number(db.prepare('SELECT COUNT(*) AS n FROM transactions').get()?.['n'])).toBe(1);
    const rules = (await request(createApp(db)).get('/api/rules').expect(200)).body as Rule[];
    expect(rules).toHaveLength(ruleCount);
    expect(rules.every((r) => r.direction === 'any' && r.minCents === null)).toBe(true);
    // Neue Spalten prüfen ihre Werte wie bei einer neuen Datenbank
    expect(() => db.exec("UPDATE rules SET direction = 'x'")).toThrow(/CHECK/);
    expect(() => db.exec('UPDATE rules SET min_cents = -1')).toThrow(/CHECK/);
    await request(createApp(db)).post('/api/rules/reapply').expect(200, { updated: 1 });
    db.close();

    // Beim nächsten Start bleibt alles, wie es ist (idempotent).
    db = openDatabase(file);
    openDbs.push(db);
    expect(Number(db.prepare('SELECT COUNT(*) AS n FROM rules').get()?.['n'])).toBe(ruleCount);
  });

  it('ergänzt die Tabelle settings in einer Datenbank aus 1.4.0/1.5.0 ohne Datenverlust', async () => {
    const file = join(tempDir(), 'budget.db');
    let db = openDatabase(file);
    insertTransactions(db, [{ date: '2026-10-01', amountCents: -100 }]);
    db.exec('DROP TABLE settings');
    db.close();

    db = openDatabase(file);
    openDbs.push(db);
    expect(Number(db.prepare('SELECT COUNT(*) AS n FROM transactions').get()?.['n'])).toBe(1);
    await request(createApp(db))
      .get('/api/settings')
      .expect(200, { initialMonth: 'current', defaultAccountId: null });
    await request(createApp(db))
      .put('/api/settings')
      .send({ initialMonth: 'previous' })
      .expect(200);
    db.close();

    // Gespeicherte Einstellung überlebt einen Neustart
    db = openDatabase(file);
    openDbs.push(db);
    await request(createApp(db))
      .get('/api/settings')
      .expect(200, { initialMonth: 'previous', defaultAccountId: null });
  });

  it('ergänzt das Budget der Kategorien in einer Datenbank bis 1.8.0 ohne Datenverlust', async () => {
    const file = join(tempDir(), 'budget.db');
    let db = openDatabase(file);
    const food = Number(
      db.prepare("SELECT id FROM categories WHERE name = 'Lebensmittel & Einkäufe'").get()?.['id'],
    );
    const [txId] = insertTransactions(db, [
      { date: '2026-10-01', counterparty: 'REWE', amountCents: -100, categoryId: food },
    ]);
    // Stand bis 1.8.0: Tabelle categories ohne Budget
    db.exec('ALTER TABLE categories DROP COLUMN budget_cents');
    const categoriesBefore = db.prepare('SELECT * FROM categories ORDER BY id').all();
    const ruleCount = Number(db.prepare('SELECT COUNT(*) AS n FROM rules').get()?.['n']);
    db.close();

    db = openDatabase(file);
    openDbs.push(db);
    expect(db.prepare('PRAGMA user_version').get()?.['user_version']).toBe(SCHEMA_VERSION);
    expect(db.prepare('SELECT * FROM categories ORDER BY id').all()).toEqual(
      categoriesBefore.map((c) => ({ ...c, budget_cents: null })),
    );
    expect(Number(db.prepare('SELECT COUNT(*) AS n FROM rules').get()?.['n'])).toBe(ruleCount);
    expect(
      db.prepare('SELECT category_id FROM transactions WHERE id = ?').get(txId!)?.['category_id'],
    ).toBe(food);
    // Neue Spalte prüft ihre Werte wie bei einer neuen Datenbank
    expect(() => db.exec('UPDATE categories SET budget_cents = -1')).toThrow(/CHECK/);
    await request(createApp(db))
      .patch(`/api/categories/${food}`)
      .send({ budgetCents: 60000 })
      .expect(200);
    db.close();

    // Beim nächsten Start bleibt das Budget erhalten (idempotent).
    db = openDatabase(file);
    openDbs.push(db);
    expect(
      db.prepare('SELECT budget_cents FROM categories WHERE id = ?').get(food)?.['budget_cents'],
    ).toBe(60000);
  });

  /** Stand bis 1.7.0: `categories.kind` ohne `savings`, keine Kategorie „Sparen & Anlegen“. */
  function downgradeToV17(db: Database): void {
    db.prepare('DELETE FROM categories WHERE name = ?').run(SAVINGS_CATEGORY_NAME);
    db.prepare('DELETE FROM settings WHERE key = ?').run(SAVINGS_SEEDED_KEY);
    const sql = String(
      db.prepare("SELECT sql FROM sqlite_schema WHERE name = 'categories'").get()?.['sql'],
    );
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec('BEGIN');
    db.exec(
      sql
        .replace('CREATE TABLE categories', 'CREATE TABLE categories_old')
        .replace("'transfer', 'savings'", "'transfer'"),
    );
    db.exec('INSERT INTO categories_old SELECT * FROM categories');
    db.exec('DROP TABLE categories');
    db.exec('ALTER TABLE categories_old RENAME TO categories');
    db.exec('COMMIT');
    db.exec('PRAGMA foreign_keys = ON');
  }

  it('ergänzt den Typ Sparen und „Sparen & Anlegen“ in einer Datenbank bis 1.7.0 ohne Datenverlust', async () => {
    const file = join(tempDir(), 'budget.db');
    let db = openDatabase(file);
    const food = Number(
      db.prepare("SELECT id FROM categories WHERE name = 'Lebensmittel & Einkäufe'").get()?.['id'],
    );
    const [txId] = insertTransactions(db, [
      { date: '2026-10-01', counterparty: 'REWE', amountCents: -100, categoryId: food },
    ]);
    db.prepare("UPDATE categories SET color = '#123456' WHERE id = ?").run(food);
    downgradeToV17(db);
    expect(() =>
      db.prepare("INSERT INTO categories (name, kind) VALUES ('X', 'savings')").run(),
    ).toThrow(/CHECK/);
    const categoriesBefore = db.prepare('SELECT * FROM categories ORDER BY id').all();
    const rulesBefore = db.prepare('SELECT * FROM rules ORDER BY id').all();
    db.close();

    db = openDatabase(file);
    openDbs.push(db);
    expect(db.prepare('PRAGMA foreign_keys').get()?.['foreign_keys']).toBe(1);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    // Vorhandene Kategorien, Regeln und Zuordnungen unverändert (gleiche IDs)
    const savings = db
      .prepare('SELECT * FROM categories WHERE name = ?')
      .get(SAVINGS_CATEGORY_NAME);
    expect(savings).toMatchObject({ kind: 'savings', is_default: 0 });
    expect(
      db.prepare('SELECT * FROM categories WHERE id != ? ORDER BY id').all(savings!['id']!),
    ).toEqual(categoriesBefore);
    expect(Number(savings!['sort'])).toBeGreaterThan(
      Math.max(
        ...categoriesBefore.filter((c) => c['is_default'] === 0).map((c) => Number(c['sort'])),
      ),
    );
    expect(
      db.prepare('SELECT * FROM rules WHERE category_id != ? ORDER BY id').all(savings!['id']!),
    ).toEqual(rulesBefore);
    const savingsRules = db
      .prepare('SELECT pattern, direction FROM rules WHERE category_id = ?')
      .all(savings!['id']!);
    expect(savingsRules).toHaveLength(
      SEED_CATEGORIES.find((c) => c.name === SAVINGS_CATEGORY_NAME)!.rules.length,
    );
    expect(savingsRules.every((r) => r['direction'] === 'out')).toBe(true);
    expect(
      db.prepare('SELECT category_id FROM transactions WHERE id = ?').get(txId!)?.['category_id'],
    ).toBe(food);
    // Index und Trigger der Fallback-Kategorien gelten wieder
    expect(() =>
      db.prepare("DELETE FROM categories WHERE is_default = 1 AND kind = 'expense'").run(),
    ).toThrow(/Standardkategorie/);
    expect(() =>
      db.prepare("UPDATE categories SET is_default = 1 WHERE name = 'Drogerie'").run(),
    ).toThrow(/UNIQUE/);
    const created = await request(createApp(db))
      .post('/api/categories')
      .send({ name: 'Bausparen', color: '#00796b', kind: 'savings' })
      .expect(201);
    expect((created.body as { kind: string }).kind).toBe('savings');

    // Gelöscht bleibt gelöscht: kein erneutes Anlegen beim nächsten Start
    await request(createApp(db))
      .delete(`/api/categories/${String(savings!['id'])}`)
      .expect(204);
    db.close();
    db = openDatabase(file);
    openDbs.push(db);
    expect(
      db.prepare('SELECT 1 FROM categories WHERE name = ?').get(SAVINGS_CATEGORY_NAME),
    ).toBeUndefined();
  });

  it('überschreibt eine eigene Kategorie „Sparen & Anlegen“ nicht', () => {
    const file = join(tempDir(), 'budget.db');
    let db = openDatabase(file);
    downgradeToV17(db);
    db.prepare(
      "INSERT INTO categories (name, color, kind, sort) VALUES (?, '#000000', 'expense', 1)",
    ).run(SAVINGS_CATEGORY_NAME.toUpperCase());
    const ruleCount = Number(db.prepare('SELECT COUNT(*) AS n FROM rules').get()?.['n']);
    db.close();

    db = openDatabase(file);
    openDbs.push(db);
    expect(
      db.prepare('SELECT name, kind FROM categories WHERE name = ?').all(SAVINGS_CATEGORY_NAME),
    ).toEqual([{ name: SAVINGS_CATEGORY_NAME.toUpperCase(), kind: 'expense' }]);
    expect(Number(db.prepare('SELECT COUNT(*) AS n FROM rules').get()?.['n'])).toBe(ruleCount);
  });

  it.each([1, 2, SCHEMA_VERSION + 1])('lehnt eine Datenbank mit Schema v%i ab', (version) => {
    const file = join(tempDir(), 'budget.db');
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE statements (id INTEGER PRIMARY KEY); PRAGMA user_version = ${version}`);
    old.close();
    expect(() => openDatabase(file)).toThrow(/budget\.db löschen/);
  });

  it('schützt die Standardkategorie und ordnet Buchungen gelöschter Kategorien ihr zu', () => {
    const db = memoryDb();
    for (const kind of ['expense', 'income']) {
      expect(() =>
        db.prepare('DELETE FROM categories WHERE is_default = 1 AND kind = ?').run(kind),
      ).toThrow(/Standardkategorie/);
    }

    const streamingId = db
      .prepare(`SELECT id FROM categories WHERE name = 'Streaming & Abos'`)
      .get()?.['id'];
    const defaultId = db
      .prepare("SELECT id FROM categories WHERE is_default = 1 AND kind = 'expense'")
      .get()?.['id'];
    const ruleId = db
      .prepare('SELECT id FROM rules WHERE category_id = ? LIMIT 1')
      .get(streamingId!)?.['id'];
    const { lastInsertRowid: statementId } = db
      .prepare(
        `INSERT INTO statements (account_id, year, month, opening_cents, closing_cents, file_hash, file_name)
         VALUES (?, 2026, 10, 0, -1299, 'hash', 'a.pdf')`,
      )
      .run(accountId(db, 'DE00'));
    db.prepare(
      `INSERT INTO transactions (statement_id, booking_date, value_date, type, counterparty, purpose,
                                 amount_cents, category_id, category_source, rule_id)
       VALUES (?, '2026-10-02', '2026-10-02', 'Lastschrift', 'NETFLIX', '', -1299, ?, 'rule', ?)`,
    ).run(statementId, streamingId!, ruleId!);

    db.prepare('DELETE FROM categories WHERE id = ?').run(streamingId!);

    const tx = db.prepare('SELECT category_id, category_source, rule_id FROM transactions').get();
    expect(tx).toEqual({ category_id: defaultId, category_source: 'default', rule_id: null });
    expect(
      Number(
        db.prepare('SELECT COUNT(*) AS n FROM rules WHERE category_id = ?').get(streamingId!)?.[
          'n'
        ],
      ),
    ).toBe(0);

    db.prepare('DELETE FROM statements').run();
    expect(Number(db.prepare('SELECT COUNT(*) AS n FROM transactions').get()?.['n'])).toBe(0);
  });

  it('erlaubt je Typ nur eine Standardkategorie', () => {
    const db = memoryDb();
    expect(() =>
      db
        .prepare(
          "INSERT INTO categories (name, color, kind, is_default) VALUES ('X', '#000000', 'income', 1)",
        )
        .run(),
    ).toThrow(/UNIQUE/);
  });

  it('ordnet Buchungen gelöschter Kategorien nach Vorzeichen der passenden Standardkategorie zu', () => {
    const db = memoryDb();
    const bargeld = Number(
      db.prepare(`SELECT id FROM categories WHERE name = 'Bargeld'`).get()?.['id'],
    );
    const [out, inc] = insertTransactions(db, [
      { date: '2026-10-01', amountCents: -500, categoryId: bargeld, source: 'manual' },
      { date: '2026-10-02', amountCents: 500, categoryId: bargeld, source: 'manual' },
    ]);
    db.prepare('DELETE FROM categories WHERE id = ?').run(bargeld);
    const nameOf = (id: number) =>
      db
        .prepare(
          'SELECT c.name, t.category_source FROM transactions t JOIN categories c ON c.id = t.category_id WHERE t.id = ?',
        )
        .get(id);
    expect(nameOf(out!)).toEqual({ name: DEFAULT_CATEGORY_NAME, category_source: 'default' });
    expect(nameOf(inc!)).toEqual({
      name: DEFAULT_INCOME_CATEGORY_NAME,
      category_source: 'default',
    });
  });

  it('ergänzt in einer bestehenden Datenbank (v3, eine Standardkategorie) „Sonstige Einnahmen“', () => {
    const file = join(tempDir(), 'budget.db');
    let db = openDatabase(file);
    // Stand vor Version 1.5.0 nachbilden: nur „Sonstiges“ als Standard, alter Index und Trigger
    db.exec(`
      UPDATE categories SET is_default = 0 WHERE kind = 'income';
      DELETE FROM categories WHERE name = '${DEFAULT_INCOME_CATEGORY_NAME}';
      DROP INDEX categories_default_per_kind;
      CREATE UNIQUE INDEX categories_single_default ON categories (is_default) WHERE is_default = 1;
      DROP TRIGGER categories_reassign_on_delete;
      CREATE TRIGGER categories_reassign_on_delete
      BEFORE DELETE ON categories
      WHEN OLD.is_default = 0
      BEGIN
        UPDATE transactions
           SET category_id = (SELECT id FROM categories WHERE is_default = 1),
               category_source = 'default', rule_id = NULL
         WHERE category_id = OLD.id;
      END;
    `);
    db.close();

    db = openDatabase(file);
    openDbs.push(db);
    expect(
      db.prepare('SELECT name, kind FROM categories WHERE is_default = 1 ORDER BY kind').all(),
    ).toEqual([
      { name: DEFAULT_CATEGORY_NAME, kind: 'expense' },
      { name: DEFAULT_INCOME_CATEGORY_NAME, kind: 'income' },
    ]);
    const indexes = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'categories'")
      .all()
      .map((r) => r['name']);
    expect(indexes).toContain('categories_default_per_kind');
    expect(indexes).not.toContain('categories_single_default');

    // Erneutes Öffnen ist idempotent
    db.close();
    db = openDatabase(file);
    openDbs.push(db);
    expect(
      Number(db.prepare('SELECT COUNT(*) AS n FROM categories WHERE is_default = 1').get()?.['n']),
    ).toBe(2);
  });

  it('übernimmt eine vorhandene Einnahmen-Kategorie „Sonstige Einnahmen“ als Standard', () => {
    const file = join(tempDir(), 'budget.db');
    let db = openDatabase(file);
    const id = db
      .prepare('SELECT id FROM categories WHERE name = ?')
      .get(DEFAULT_INCOME_CATEGORY_NAME)?.['id'];
    db.prepare('UPDATE categories SET is_default = 0 WHERE id = ?').run(id!);
    db.close();

    db = openDatabase(file);
    openDbs.push(db);
    expect(
      db.prepare("SELECT id FROM categories WHERE is_default = 1 AND kind = 'income'").get()?.[
        'id'
      ],
    ).toBe(id);
  });

  it('legt „Sonstige Einnahmen“ unter freiem Namen an, wenn der Name anderweitig belegt ist', () => {
    const file = join(tempDir(), 'budget.db');
    let db = openDatabase(file);
    db.exec(`
      UPDATE categories SET is_default = 0 WHERE kind = 'income';
      UPDATE categories SET kind = 'expense' WHERE name = '${DEFAULT_INCOME_CATEGORY_NAME}';
    `);
    db.close();

    db = openDatabase(file);
    openDbs.push(db);
    expect(
      db.prepare("SELECT name FROM categories WHERE is_default = 1 AND kind = 'income'").get(),
    ).toEqual({ name: `${DEFAULT_INCOME_CATEGORY_NAME} (2)` });
  });

  it('verhindert doppelte Auszüge (Konto + Monat, Datei-Hash)', () => {
    const db = memoryDb();
    const insert = db.prepare(
      `INSERT INTO statements (account_id, year, month, opening_cents, closing_cents, file_hash, file_name)
       VALUES (?, 2026, 10, 0, 0, ?, 'a.pdf')`,
    );
    const a1 = accountId(db, 'DE01');
    const a2 = accountId(db, 'DE02');
    insert.run(a1, 'h1');
    expect(() => insert.run(a1, 'h2')).toThrow(/UNIQUE/);
    expect(() => insert.run(a2, 'h1')).toThrow(/UNIQUE/);
  });

  it('löscht mit einem Konto alle Auszüge und Buchungen', () => {
    const db = memoryDb();
    insertTransactions(db, [{ date: '2026-10-01', amountCents: -100 }], 'DE01');
    insertTransactions(db, [{ date: '2026-10-01', amountCents: -200 }], 'DE02');
    db.prepare('DELETE FROM accounts WHERE iban = ?').run('DE01');
    const rows = db.prepare('SELECT amount_cents FROM transactions').all();
    expect(rows).toEqual([{ amount_cents: -200 }]);
  });
});

describe('Konfiguration', () => {
  it('nutzt im Addon-Modus /data und den Ingress-IP-Filter', () => {
    const config = loadConfig({ ADDON_MODE: '1' });
    expect(config.dbPath).toBe('/data/budget.db');
    expect(config.uploadsDir).toBe('/data/uploads');
    expect(config.port).toBe(8099);
    expect(config.host).toBe('0.0.0.0');
    expect(config.allowedIps).toContain(INGRESS_PROXY_IP);
  });

  it('ist lokal ohne IP-Filter und per Env überschreibbar', () => {
    expect(loadConfig({}).allowedIps).toBeNull();
    const config = loadConfig({
      DB_PATH: '/tmp/x.db',
      ALLOWED_IPS: '10.0.0.1, 10.0.0.2',
      PORT: '9000',
    });
    expect(config.dbPath).toBe('/tmp/x.db');
    expect(config.allowedIps).toEqual(['10.0.0.1', '10.0.0.2']);
    expect(config.port).toBe(9000);
  });
});

describe('HTTP-Server', () => {
  it('liefert Health-Check und JSON-404 unter /api', async () => {
    const app = createApp(memoryDb(), { version: '1.2.3' });
    await request(app).get('/api/health').expect(200, { status: 'ok', version: '1.2.3' });
    const res = await request(app).get('/api/unknown').expect(404);
    expect(res.body.code).toBe('NOT_FOUND');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('antwortet auf ungültiges JSON mit 400', async () => {
    const app = createApp(memoryDb());
    await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{kaputt')
      .expect(400);
  });

  it('liefert die Angular-App statisch aus (SPA-Fallback)', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'index.html'), '<html><base href="./"></html>');
    writeFileSync(join(dir, 'main-ABCDEFGH.js'), 'console.log(1)');
    const app = createApp(memoryDb(), { staticDir: dir });

    const index = await request(app).get('/').expect(200);
    expect(index.text).toContain('base href="./"');
    expect(index.headers['cache-control']).toBe('no-cache');

    const asset = await request(app).get('/main-ABCDEFGH.js').expect(200);
    expect(asset.headers['cache-control']).toContain('immutable');

    await request(app).get('/irgendwas').expect(200);
  });

  it('blockiert im Addon-Modus Anfragen, die nicht vom Ingress-Proxy kommen', async () => {
    // supertest verbindet über Loopback
    const blocked = createApp(memoryDb(), { allowedIps: [INGRESS_PROXY_IP] });
    await request(blocked).get('/api/unknown').set('X-Forwarded-For', INGRESS_PROXY_IP).expect(403);
    await request(blocked).get('/').expect(403);

    const allowed = createApp(memoryDb(), { allowedIps: [INGRESS_PROXY_IP, '127.0.0.1', '::1'] });
    await request(allowed).get('/api/health').expect(200);
  });

  it('lässt den Health-Check für den Watchdog auch ohne Ingress-Proxy zu', async () => {
    // Der Supervisor-Watchdog ruft /api/health direkt auf, nicht über den Ingress-Proxy.
    const app = createApp(memoryDb(), { allowedIps: [INGRESS_PROXY_IP], version: '1.2.3' });
    await request(app).get(HEALTH_PATH).expect(200, { status: 'ok', version: '1.2.3' });
    await request(app).head(HEALTH_PATH).expect(200);
    // Nur genau dieser Pfad und nur lesend
    await request(app).post(HEALTH_PATH).expect(403);
    await request(app).get('/api/health/').expect(403);
    await request(app).get('/api/HEALTH').expect(403);
  });

  it('normalisiert IPv4-mapped-Adressen', () => {
    expect(normalizeIp('::ffff:172.30.32.2')).toBe(INGRESS_PROXY_IP);
    let passed = false;
    ipFilter([INGRESS_PROXY_IP])(
      { socket: { remoteAddress: '::ffff:172.30.32.2' } } as never,
      {} as never,
      () => (passed = true),
    );
    expect(passed).toBe(true);
  });
});
