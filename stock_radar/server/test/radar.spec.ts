import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Alert, Analysis } from '../../shared/api-types.js';
import { createApp } from '../src/app.js';
import { loadConfig, readAddonOptions } from '../src/config.js';
import {
  alertMessage,
  HomeAssistantClient,
  HomeAssistantNotifier,
  OPPORTUNITY_EVENT,
} from '../src/home-assistant.js';
import { YahooClient, YahooError, type History } from '../src/market/yahoo.js';
import { Scanner } from '../src/scanner.js';
import { openDatabase, RadarStore } from '../src/store.js';
import { bars } from './analysis.spec.js';

const tempDirs: string[] = [];
afterEach(() => {
  tempDirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
  vi.restoreAllMocks();
});

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const linear = (n: number, from: number, step: number): number[] =>
  Array.from({ length: n }, (_, i) => from + i * step);

/** Kurse, die zu einem hohen Score führen (Aufwärtstrend mit Rücksetzer an die 50-Tage-Linie) */
const BULLISH = [...linear(250, 50, 0.4), ...linear(8, 149, -1.2)];
/** Seitwärts – neutraler Score */
const FLAT = linear(260, 100, 0);

function history(symbol: string, closes: number[]): History {
  return { symbol, name: `${symbol} AG`, currency: 'EUR', exchange: 'XETRA', bars: bars(closes) };
}

/** Yahoo-Ersatz mit festen Kursreihen je Kürzel */
function fakeYahoo(data: Record<string, number[] | Error>) {
  return {
    history: vi.fn(async (symbol: string) => {
      const entry = data[symbol];
      if (entry instanceof Error) throw entry;
      return entry ? history(symbol, entry) : null;
    }),
    search: vi.fn(async () => [
      { symbol: 'SAP.DE', name: 'SAP SE', exchange: 'XETRA', type: 'Aktie' },
    ]),
  } as unknown as YahooClient & { history: ReturnType<typeof vi.fn> };
}

function setup(data: Record<string, number[] | Error>, minScore = 70) {
  const store = new RadarStore(openDatabase(':memory:'));
  const yahoo = fakeYahoo(data);
  const onAlert = vi.fn();
  const onScanned = vi.fn();
  const scanner = new Scanner(store, yahoo, {
    intervalMinutes: 60,
    minScore,
    cooldownDays: 7,
    onAlert,
    onScanned,
    log: () => undefined,
  });
  const app = createApp({ deps: { store, scanner, yahoo } });
  return { store, yahoo, scanner, app, onAlert, onScanned };
}

describe('YahooClient', () => {
  const chart = {
    chart: {
      result: [
        {
          meta: {
            symbol: 'SAP.DE',
            longName: 'SAP SE',
            currency: 'EUR',
            fullExchangeName: 'XETRA',
          },
          // 2025-01-02 und 2025-01-03 (16:00 UTC) sowie ein Wert ohne Kurs
          timestamp: [1735833600, 1735920000, 1736006400],
          indicators: { quote: [{ close: [100, 101.5, null], volume: [1000, null, 5] }] },
        },
      ],
    },
  };

  it('liest Tageskurse und Stammdaten', async () => {
    const fetchFn = vi.fn(async () => json(chart));
    const h = await new YahooClient({ fetchFn, baseUrl: 'http://y' }).history('SAP.DE');
    expect((fetchFn.mock.calls[0] as unknown as [string])[0]).toBe(
      'http://y/v8/finance/chart/SAP.DE?interval=1d&range=2y',
    );
    expect(h).toEqual({
      symbol: 'SAP.DE',
      name: 'SAP SE',
      currency: 'EUR',
      exchange: 'XETRA',
      bars: [
        { date: '2025-01-02', close: 100, volume: 1000 },
        { date: '2025-01-03', close: 101.5, volume: null },
      ],
    });
  });

  it('liefert null für unbekannte Kürzel und wirft bei Fehlern', async () => {
    const notFound = new YahooClient({ fetchFn: async () => new Response('', { status: 404 }) });
    expect(await notFound.history('XX')).toBeNull();
    const empty = new YahooClient({ fetchFn: async () => json({ chart: { result: null } }) });
    expect(await empty.history('XX')).toBeNull();
    const minimal = new YahooClient({ fetchFn: async () => json({ chart: { result: [{}] } }) });
    expect(await minimal.history('XX')).toMatchObject({ symbol: 'XX', name: 'XX', bars: [] });

    const broken = new YahooClient({ fetchFn: async () => new Response('', { status: 500 }) });
    await expect(broken.history('XX')).rejects.toThrow(YahooError);
    const offline = new YahooClient({
      fetchFn: async () => {
        throw new Error('offline');
      },
    });
    await expect(offline.search('SAP')).rejects.toThrow(/nicht erreichbar/);
  });

  it('sucht Kürzel und filtert unpassende Treffer', async () => {
    const fetchFn = vi.fn(async () =>
      json({
        quotes: [
          {
            symbol: 'SAP.DE',
            longname: 'SAP SE',
            exchDisp: 'XETRA',
            typeDisp: 'Equity',
            quoteType: 'EQUITY',
          },
          { symbol: 'SAP', shortname: 'SAP ADR', exchange: 'NYQ', quoteType: 'EQUITY' },
          { symbol: 'SAPX', quoteType: 'OPTION' },
          { name: 'ohne Kürzel', quoteType: 'EQUITY' },
        ],
      }),
    );
    const results = await new YahooClient({ fetchFn }).search('SAP SE');
    expect(String((fetchFn.mock.calls[0] as unknown as [string])[0])).toContain('q=SAP%20SE');
    expect(results).toEqual([
      { symbol: 'SAP.DE', name: 'SAP SE', exchange: 'XETRA', type: 'Equity' },
      { symbol: 'SAP', name: 'SAP ADR', exchange: 'NYQ', type: 'EQUITY' },
    ]);
    expect(await new YahooClient({ fetchFn: async () => json(null) }).search('x')).toEqual([]);
  });
});

describe('RadarStore', () => {
  const analysis = (date: string, score = 80): Analysis =>
    ({
      symbol: 'SAP.DE',
      name: 'SAP SE',
      currency: 'EUR',
      price: 100,
      date,
      score,
      rating: 'strong',
      signals: [
        { id: 'a', label: 'Gut', detail: '', direction: 'bullish', weight: 10 },
        { id: 'b', label: 'Schlecht', detail: '', direction: 'bearish', weight: -5 },
      ],
      indicators: {},
    }) as unknown as Analysis;

  it('legt die Datenbank an und behält Daten beim erneuten Öffnen', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stock-radar-db-'));
    tempDirs.push(dir);
    const file = join(dir, 'sub', 'radar.db');
    const first = new RadarStore(openDatabase(file));
    first.add({ symbol: 'SAP.DE', name: 'SAP', currency: 'EUR', exchange: 'XETRA' });
    const again = new RadarStore(openDatabase(file));
    expect(again.symbols()).toEqual(['SAP.DE']);
  });

  it('meldet je Wert höchstens einmal innerhalb der Sperrfrist', () => {
    const store = new RadarStore(openDatabase(':memory:'), () => new Date('2025-03-01T10:00:00Z'));
    store.add({ symbol: 'SAP.DE', name: 'SAP', currency: 'EUR', exchange: 'XETRA' });
    const alert = store.addAlert(analysis('2025-03-01'), 7);
    expect(alert).toMatchObject({ symbol: 'SAP.DE', score: 80, signals: ['Gut'] });
    expect(store.addAlert(analysis('2025-03-01'), 7)).toBeNull();
    expect(store.addAlert(analysis('2025-03-05'), 7)).toBeNull();
    expect(store.addAlert(analysis('2025-03-08'), 7)).not.toBeNull();
    expect(store.alerts().map((a) => a.date)).toEqual(['2025-03-08', '2025-03-01']);
    store.clearAlerts();
    expect(store.alerts()).toEqual([]);
  });

  it('behält bei einem Fehler die letzte Analyse', () => {
    const store = new RadarStore(openDatabase(':memory:'));
    store.add({ symbol: 'SAP.DE', name: 'SAP', currency: 'EUR', exchange: 'XETRA' });
    store.saveAnalysis('SAP.DE', analysis('2025-03-01'), bars([1, 2]), null);
    store.saveAnalysis('SAP.DE', null, null, 'Yahoo down');
    const entry = store.get('SAP.DE')!;
    expect(entry.analysis?.date).toBe('2025-03-01');
    expect(entry.name).toBe('SAP SE');
    expect(entry.error).toBe('Yahoo down');
    expect(store.bars('SAP.DE')).toHaveLength(2);
    expect(store.bars('XX')).toEqual([]);
    expect(store.remove('SAP.DE')).toBe(true);
    expect(store.remove('SAP.DE')).toBe(false);
  });
});

describe('Scanner', () => {
  it('bewertet alle Werte, meldet Chancen und teilt laufende Prüfungen', async () => {
    const { store, scanner, onAlert, onScanned } = setup({ 'UP.DE': BULLISH, 'FLAT.DE': FLAT });
    store.add({ symbol: 'UP.DE', name: 'Up', currency: 'EUR', exchange: '' });
    store.add({ symbol: 'FLAT.DE', name: 'Flat', currency: 'EUR', exchange: '' });

    const run = scanner.scan();
    expect(scanner.scan()).toBe(run);
    expect(scanner.status().running).toBe(true);
    const result = await run;

    expect(result).toMatchObject({ analysed: 2, failed: 0 });
    expect(result.alerts.map((a) => a.symbol)).toEqual(['UP.DE']);
    expect(onAlert).toHaveBeenCalledTimes(1);
    expect(onScanned).toHaveBeenCalledTimes(1);
    expect(store.list().map((e) => e.symbol)).toEqual(['UP.DE', 'FLAT.DE']);
    expect(scanner.status()).toMatchObject({ running: false, lastError: null, symbols: 2 });

    // Zweiter Lauf am selben Tag meldet nichts erneut
    expect((await scanner.scan()).alerts).toEqual([]);
  });

  it('merkt sich Fehler je Wert und übersteht fehlschlagende Rückrufe', async () => {
    const { store, scanner } = setup({
      'ERR.DE': new Error('Zeitüberschreitung'),
      'SHORT.DE': [1, 2, 3],
      'UP.DE': BULLISH,
    });
    const failing = new Scanner(store, fakeYahoo({ 'UP.DE': BULLISH, 'SHORT.DE': [1, 2, 3] }), {
      intervalMinutes: 60,
      minScore: 50,
      cooldownDays: 1,
      delayMs: 1,
      onAlert: () => Promise.reject(new Error('HA weg')),
      onScanned: () => {
        throw new Error('Sensor weg');
      },
      log: () => undefined,
    });
    for (const symbol of ['ERR.DE', 'UP.DE', 'GONE.DE', 'SHORT.DE']) {
      store.add({ symbol, name: symbol, currency: 'EUR', exchange: '' });
    }
    const result = await scanner.scan();
    expect(result.failed).toBe(3);
    expect(store.get('ERR.DE')!.error).toBe('Zeitüberschreitung');
    expect(store.get('GONE.DE')!.error).toMatch(/unbekannt/);
    expect(store.get('SHORT.DE')!.error).toMatch(/Zu wenig/);
    expect(scanner.status().lastError).toBe('3 von 4 Abrufen fehlgeschlagen');

    store.clearAlerts();
    const second = await failing.scan(['UP.DE']);
    expect(second.alerts).toHaveLength(1);
  });

  it('nimmt Werte auf und weist ungültige zurück', async () => {
    const { store, scanner } = setup({
      'SAP.DE': FLAT,
      'SHORT.DE': [1, 2],
      'ERR.DE': new Error('Yahoo down'),
      'EMPTY.DE': [],
    });
    const result = await scanner.addSymbols(
      [' sap.de ', 'SAP.DE', '', 'b@d', 'NOPE', 'ERR.DE', 'EMPTY.DE', 'SHORT.DE'],
      10,
    );
    expect(result.added.map((e) => e.symbol)).toEqual(['SAP.DE', 'SHORT.DE']);
    expect(result.added[0]!.analysis).not.toBeNull();
    expect(result.added[1]!.error).toMatch(/Zu wenig/);
    expect(result.rejected).toEqual([
      { symbol: 'B@D', reason: 'Ungültiges Kürzel' },
      { symbol: 'NOPE', reason: 'Bei Yahoo Finance nicht gefunden' },
      { symbol: 'ERR.DE', reason: 'Yahoo down' },
      { symbol: 'EMPTY.DE', reason: 'Bei Yahoo Finance nicht gefunden' },
    ]);
    const again = await scanner.addSymbols(['SAP.DE', 'NEW.DE'], 2);
    expect(again.rejected).toEqual([
      { symbol: 'SAP.DE', reason: 'Bereits in der Watchlist' },
      { symbol: 'NEW.DE', reason: 'Die Watchlist ist auf 2 Werte begrenzt' },
    ]);
    expect(store.symbols()).toHaveLength(2);
  });

  it('läuft regelmäßig, bis es gestoppt wird', () => {
    vi.useFakeTimers();
    try {
      const { scanner, yahoo, store } = setup({ 'A.DE': FLAT });
      store.add({ symbol: 'A.DE', name: 'A', currency: 'EUR', exchange: '' });
      scanner.start();
      expect(scanner.status().nextRunAt).not.toBeNull();
      expect(yahoo.history).toHaveBeenCalledTimes(1);
      scanner.stop();
      expect(scanner.status().nextRunAt).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('verwirft Ergebnisse für Werte, die während der Prüfung entfernt wurden', async () => {
    const { store, scanner, yahoo } = setup({ 'A.DE': BULLISH });
    store.add({ symbol: 'A.DE', name: 'A', currency: 'EUR', exchange: '' });
    yahoo.history.mockImplementationOnce(async (symbol: string) => {
      store.remove(symbol);
      return history(symbol, BULLISH);
    });
    const result = await scanner.scan();
    expect(result.alerts).toEqual([]);
    expect(store.alerts()).toEqual([]);
  });
});

describe('Home Assistant', () => {
  const alert: Alert = {
    id: 1,
    symbol: 'SAP.DE',
    name: 'SAP SE',
    date: '2025-03-01',
    createdAt: '2025-03-01T10:00:00Z',
    score: 82,
    price: 1234.5,
    currency: 'EUR',
    signals: ['Golden Cross', 'MACD-Kaufsignal'],
  };

  it('formatiert die Meldung', () => {
    expect(alertMessage(alert)).toContain('**SAP SE** (SAP.DE) – Score 82/100 bei 1.234,50 EUR');
    expect(alertMessage({ ...alert, signals: [] })).toContain('keine Einzelsignale');
  });

  it('löst Ereignis, Benachrichtigung und Notify-Dienst aus', async () => {
    const fetchFn = vi.fn(async () => json({}));
    const notifier = new HomeAssistantNotifier(
      new HomeAssistantClient('tok', 'http://ha', fetchFn),
      {
        persistentNotification: true,
        notifyService: 'notify.mobile_app_handy',
        publishSensors: true,
        minScore: 70,
      },
    );
    await notifier.notify(alert);
    const calls = fetchFn.mock.calls as unknown as [string, RequestInit][];
    expect(calls.map(([url]) => url)).toEqual([
      `http://ha/events/${OPPORTUNITY_EVENT}`,
      'http://ha/services/persistent_notification/create',
      'http://ha/services/notify/mobile_app_handy',
    ]);
    expect(calls[0]![1].headers).toMatchObject({ Authorization: 'Bearer tok' });
    expect(JSON.parse(String(calls[1]![1].body))).toMatchObject({
      notification_id: 'stock_radar_sap_de',
    });
    expect(JSON.parse(String(calls[2]![1].body)).message).not.toContain('**');
  });

  it('protokolliert Fehler, ohne abzubrechen, und veröffentlicht den Sensor', async () => {
    const log = vi.fn();
    const fetchFn = vi.fn(async () => new Response('', { status: 500 }));
    const client = new HomeAssistantClient('tok', 'http://ha', fetchFn);
    const notifier = new HomeAssistantNotifier(client, {
      persistentNotification: false,
      notifyService: null,
      publishSensors: true,
      minScore: 70,
      log,
    });
    await notifier.notify(alert);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('Ereignis für SAP.DE'));

    const { store, scanner } = setup({ 'UP.DE': BULLISH, 'FLAT.DE': FLAT });
    await scanner.addSymbols(['UP.DE', 'FLAT.DE', 'MISSING'], 10);
    const ok = vi.fn(async () => json({}));
    await new HomeAssistantNotifier(new HomeAssistantClient('t', 'http://ha', ok), {
      persistentNotification: true,
      notifyService: null,
      publishSensors: true,
      minScore: 70,
    }).publish(store.list());
    const [url, init] = ok.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://ha/states/sensor.aktienradar_chancen');
    const body = JSON.parse(String(init.body));
    expect(body.state).toBe(1);
    expect(body.attributes.symbols).toEqual(['UP.DE']);
    expect(body.attributes.top).toHaveLength(2);

    await notifier.publish(store.list());
    expect(log).toHaveBeenCalledWith(expect.stringContaining('Sensor'));
    const off = vi.fn();
    await new HomeAssistantNotifier(new HomeAssistantClient('t', 'http://ha', off), {
      persistentNotification: true,
      notifyService: null,
      publishSensors: false,
      minScore: 70,
    }).publish(store.list());
    expect(off).not.toHaveBeenCalled();
  });
});

describe('Konfiguration (Add-on-Optionen)', () => {
  it('liest Optionen und begrenzt Werte', () => {
    const config = loadConfig(
      { SUPERVISOR_TOKEN: 'x' },
      { scan_interval: 5, min_score: 75, alert_cooldown_days: 3, notify_service: 'mobile_app_a' },
    );
    expect(config).toMatchObject({
      scanIntervalMinutes: 15,
      minScore: 75,
      cooldownDays: 3,
      notifyService: 'mobile_app_a',
      persistentNotification: true,
      publishSensors: true,
    });
    const local = loadConfig({}, { notify_service: 'notify.x', min_score: 1.5 });
    expect(local).toMatchObject({
      supervisorToken: null,
      notifyService: null,
      persistentNotification: false,
      minScore: 70,
      scanIntervalMinutes: 60,
    });
    expect(
      loadConfig({ SUPERVISOR_TOKEN: 'x' }, { notify_service: 'bad name' }).notifyService,
    ).toBeNull();
  });

  it('liest options.json im Addon-Modus', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stock-radar-opt-'));
    tempDirs.push(dir);
    expect(readAddonOptions(dir)).toEqual({});
    writeFileSync(join(dir, 'options.json'), JSON.stringify({ min_score: 80 }));
    expect(loadConfig({ ADDON_MODE: '1', DATA_DIR: dir }).minScore).toBe(80);
    writeFileSync(join(dir, 'options.json'), 'null');
    expect(readAddonOptions(dir)).toEqual({});
  });
});

describe('REST-API', () => {
  it('verwaltet die Watchlist', async () => {
    const { app } = setup({ 'UP.DE': BULLISH, 'FLAT.DE': FLAT });
    await request(app).get('/api/watchlist').expect(200, []);

    const added = await request(app)
      .post('/api/watchlist')
      .send({ symbols: ['up.de', 'flat.de', 'NOPE'] })
      .expect(201);
    expect(added.body.added).toHaveLength(2);
    expect(added.body.rejected).toHaveLength(1);
    const none = await request(app)
      .post('/api/watchlist')
      .send({ symbols: ['NOPE'] })
      .expect(200);
    expect(none.body.added).toEqual([]);

    for (const body of [
      {},
      { symbols: [] },
      { symbols: [1] },
      { symbols: new Array(51).fill('A') },
    ]) {
      await request(app).post('/api/watchlist').send(body).expect(400);
    }

    const list = await request(app).get('/api/watchlist').expect(200);
    expect(list.body.map((e: { symbol: string }) => e.symbol)).toEqual(['UP.DE', 'FLAT.DE']);

    const detail = await request(app).get('/api/watchlist/up.de').expect(200);
    expect(detail.body.history).toHaveLength(252);
    expect(detail.body.sma50).toHaveLength(252);
    expect(detail.body.sma200[251]).not.toBeNull();
    await request(app).get('/api/watchlist/XX').expect(404);

    await request(app).delete('/api/watchlist/FLAT.DE').expect(204);
    await request(app).delete('/api/watchlist/FLAT.DE').expect(404);
  });

  it('liefert Suche, Status, Meldungen und startet Prüfungen', async () => {
    const { app, scanner } = setup({ 'UP.DE': BULLISH });
    const search = await request(app).get('/api/search').query({ q: 'SAP' }).expect(200);
    expect(search.body[0].symbol).toBe('SAP.DE');
    await request(app).get('/api/search').expect(400);
    await request(app)
      .get('/api/search')
      .query({ q: 'x'.repeat(61) })
      .expect(400);

    await request(app)
      .post('/api/watchlist')
      .send({ symbols: ['UP.DE'] })
      .expect(201);
    const alerts = await request(app).get('/api/alerts').expect(200);
    expect(alerts.body).toHaveLength(1);
    await request(app).delete('/api/alerts').expect(204);
    await request(app).get('/api/alerts').expect(200, []);

    const status = await request(app).post('/api/scan').expect(202);
    expect(status.body).toMatchObject({ running: true, symbols: 1, minScore: 70 });
    await scanner.scan();
    const after = await request(app).get('/api/status').expect(200);
    expect(after.body.running).toBe(false);
    expect(after.body.lastRunAt).not.toBeNull();
  });
});
