import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, type Database } from '../src/db/database.js';
import { DepotService } from '../src/depot.service.js';
import {
  HomeAssistantClient,
  HomeAssistantSync,
  positionSensorId,
  SENSORS,
  type FetchFn,
} from '../src/home-assistant.js';
import {
  BUY_LINES,
  DEPOT_B,
  fakePdf,
  STATEMENT_LINES,
  textReader,
  tradeLines,
} from './fixtures.js';

const ISIN = 'IE00B4L5Y983';

let db: Database;
let depot: DepotService;

beforeEach(async () => {
  db = openDatabase(':memory:');
  depot = new DepotService(db, { today: () => '2026-07-01', readPdf: textReader });
  await depot.importPdf(fakePdf(BUY_LINES), 'kauf.pdf');
});

afterEach(() => db.close());

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status });

describe('HomeAssistantClient', () => {
  it('liest Zahlenwerte und sendet das Token mit', async () => {
    const fetchFn = vi.fn<FetchFn>(async () => json({ state: '61.5' }));
    const client = new HomeAssistantClient('geheim', 'http://ha/api', fetchFn);
    expect(await client.numericState('sensor.kurs')).toBe(61.5);
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe('http://ha/api/states/sensor.kurs');
    expect((init!.headers as Record<string, string>)['Authorization']).toBe('Bearer geheim');
  });

  it('liefert null für fehlende oder nicht numerische Zustände', async () => {
    const states = [json({}, 404), json({ state: 'unavailable' }), json({ state: '' })];
    const client = new HomeAssistantClient('t', 'http://ha/api', async () => states.shift()!);
    expect(await client.numericState('sensor.a')).toBeNull();
    expect(await client.numericState('sensor.b')).toBeNull();
    expect(await client.numericState('sensor.c')).toBeNull();
  });

  it('meldet Fehler beim Setzen eines Zustands', async () => {
    const client = new HomeAssistantClient('t', undefined, async () => json({}, 401));
    await expect(client.setState('sensor.x', 1, {})).rejects.toThrow(/401/);
  });
});

describe('HomeAssistantSync', () => {
  it('übernimmt Kurse aus Entitäten und veröffentlicht die Sensoren', async () => {
    depot.setPriceEntity(ISIN, 'sensor.msci_world');
    const posted = new Map<string, { state: number; attributes: Record<string, unknown> }>();
    const fetchFn: FetchFn = async (url, init) => {
      if (init?.method === 'POST') {
        posted.set(String(url).split('/').at(-1)!, JSON.parse(String(init.body)));
        return json({});
      }
      return json({ state: '60' });
    };
    const sync = new HomeAssistantSync(depot, new HomeAssistantClient('t', 'http://ha', fetchFn), {
      publishSensors: true,
    });

    await sync.sync();

    expect(depot.overview().positions[0]).toMatchObject({ price: 60, priceSource: 'ha' });
    expect(posted.size).toBe(SENSORS.length);
    expect(posted.get('sensor.ing_depot_wert')).toEqual({
      state: 180,
      attributes: {
        friendly_name: 'ING Depot Depotwert',
        unit_of_measurement: '€',
        icon: 'mdi:bank',
        device_class: 'monetary',
        stand: '2026-07-01',
      },
    });
    expect(posted.get('sensor.ing_depot_investiert_jahr')!.state).toBe(173.28);
    expect(posted.get('sensor.ing_depot_kursgewinn')!.state).toBe(6.72);
    expect(posted.get('sensor.ing_depot_kursgewinn_prozent')).toMatchObject({
      state: 3.88,
      attributes: { unit_of_measurement: '%' },
    });
    expect(posted.get('sensor.ing_depot_interner_zinsfuss')).toMatchObject({
      state: depot.overview().irr.total.pct,
      attributes: { unit_of_measurement: '%', seit: expect.any(String), pro_jahr: false },
    });
    expect(posted.get('sensor.ing_depot_interner_zinsfuss_jahr')).toMatchObject({
      state: depot.overview().irr.year.pct,
      attributes: { unit_of_measurement: '%', seit: expect.any(String), pro_jahr: false },
    });
  });

  describe('Kursgewinn der letzten 7 Tage', () => {
    const publish = async (service: DepotService) => {
      const setState = vi.fn(async () => undefined);
      const client = { setState } as unknown as HomeAssistantClient;
      await new HomeAssistantSync(service, client, { publishSensors: true }).publishSensors();
      const states = new Map(
        setState.mock.calls.map(([id, state, attributes]: unknown[]) => [
          id,
          { state, attributes },
        ]),
      );
      return {
        euro: states.get('sensor.ing_depot_kursgewinn_7_tage'),
        percent: states.get('sensor.ing_depot_kursgewinn_7_tage_prozent'),
      };
    };

    it('meldet € und % gegenüber dem Schlusskurs von vor 7 Tagen', async () => {
      depot.storePriceHistory(ISIN, [
        { date: '2026-06-23', price: 40 },
        { date: '2026-06-24', price: 50 },
        { date: '2026-06-25', price: 70 },
      ]);
      depot.addPrice(ISIN, { price: 55, date: '2026-07-01' });
      const { euro, percent } = await publish(depot);
      expect(euro).toMatchObject({
        state: 15,
        attributes: {
          unit_of_measurement: '€',
          device_class: 'monetary',
          prozent: 10,
          seit: '2026-06-24',
          ohne_kurs: [],
        },
      });
      expect(percent).toMatchObject({ state: 10, attributes: { unit_of_measurement: '%' } });
    });

    it('rechnet Käufe und Verkäufe heraus, auch über mehrere Depots', async () => {
      depot.storePriceHistory(ISIN, [{ date: '2026-06-24', price: 50 }]);
      depot.addPrice(ISIN, { price: 60, date: '2026-07-01' });
      // Kauf in Depot B: 3 Stück für 173,28 €; Verkauf in Depot A: 2 Stück für 160 − 4,90 €
      await depot.importPdf(
        fakePdf(tradeLines({ depot: DEPOT_B, order: '3.001', date: '26.06.2026' })),
        'kauf-b.pdf',
      );
      await depot.importPdf(
        fakePdf(
          tradeLines({
            kind: 'Verkauf',
            order: '4.001',
            date: '29.06.2026',
            quantity: '2,00',
            price: '80,00',
            gross: '160,00',
            fee: '4,90',
            total: '155,10',
          }),
        ),
        'verkauf.pdf',
      );
      // A: 60 + 155,10 − 150 = 65,10; B: 180 − 173,28 = 6,72; Basis 150 + 173,28
      expect(depot.recentGain(7)).toEqual({
        from: '2026-06-24',
        gainCents: 7182,
        gainPct: 22.22,
        excluded: [],
      });
    });

    it('meldet „unknown“, wenn zum Bezugstag nur ein veralteter Kurs bekannt ist', async () => {
      // Letzter Kurs vor dem 24.06. ist der Kaufkurs vom 15.03.
      depot.addPrice(ISIN, { price: 60, date: '2026-07-01' });
      const { euro, percent } = await publish(depot);
      expect(euro).toMatchObject({
        state: 'unknown',
        attributes: { prozent: null, ohne_kurs: ['iShs Core MSCI World U.ETF'] },
      });
      expect(percent!.state).toBe('unknown');
    });

    it('beginnt bei einem Startpunkt im Zeitraum an dessen Stichtag', async () => {
      const service = new DepotService(db, { today: () => '2026-01-03', readPdf: textReader });
      await service.importPdf(fakePdf(STATEMENT_LINES), 'auszug.pdf');
      const id = service.listDepots()[0]!.id;
      const statement = service.listDocuments().find((d) => d.type === 'statement')!;
      service.updateDepot(id, { startDocumentId: statement.id });
      service.addPrice(ISIN, { price: 51, date: '2026-01-02' });
      // 10 Stück: 50 € → 51 €
      expect(service.recentGain(7)).toMatchObject({ gainCents: 1000, excluded: [] });
      // Startpunkt noch in der Zukunft: kein Bestand
      const earlier = new DepotService(db, { today: () => '2025-12-01', readPdf: textReader });
      expect(earlier.recentGain(7)).toMatchObject({ gainCents: 0, gainPct: null });
    });
  });

  it('meldet den Zinsfuß des Jahres auch, wenn alte Käufe fehlen', async () => {
    const overview = depot.overview();
    const total = { ...overview.irr.total, pct: null, reason: 'Käufe fehlen: MSCI World.' };
    const year = { ...overview.irr.year, pct: 17.96 };
    vi.spyOn(depot, 'overview').mockReturnValue({ ...overview, irr: { total, year } });
    const setState = vi.fn(async () => undefined);
    const client = { setState } as unknown as HomeAssistantClient;

    await new HomeAssistantSync(depot, client, { publishSensors: true }).publishSensors();

    const states = new Map(setState.mock.calls.map((call: unknown[]) => [call[0], call[1]]));
    expect(states.get('sensor.ing_depot_interner_zinsfuss_jahr')).toBe(17.96);
    expect(states.has('sensor.ing_depot_interner_zinsfuss')).toBe(false);
  });

  it('lässt Sensoren ohne Wert aus und veröffentlicht nichts, wenn abgeschaltet', async () => {
    const empty = new DepotService(openDatabase(':memory:'), { today: () => '2026-07-01' });
    const fetchFn = vi.fn<FetchFn>(async () => json({}));
    const client = new HomeAssistantClient('t', 'http://ha', fetchFn);

    await new HomeAssistantSync(empty, client, { publishSensors: true }).publishSensors();
    // Prozentwerte sind bei leerem Depot nicht definiert
    expect(fetchFn).toHaveBeenCalledTimes(SENSORS.length - 4);

    fetchFn.mockClear();
    await new HomeAssistantSync(depot, client, { publishSensors: false }).sync();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('protokolliert Fehler, statt abzustürzen', async () => {
    depot.setPriceEntity(ISIN, 'sensor.msci_world');
    const log = vi.fn();
    let mode: 'invalid' | 'throw' = 'invalid';
    const fetchFn: FetchFn = async (_url, init) => {
      if (init?.method === 'POST') return json({}, 500);
      if (mode === 'throw') throw new Error('offline');
      return json({ state: 'unknown' });
    };
    const sync = new HomeAssistantSync(depot, new HomeAssistantClient('t', 'http://ha', fetchFn), {
      publishSensors: true,
      log,
    });

    expect(await sync.refreshPrices()).toBe(0);
    mode = 'throw';
    expect(await sync.refreshPrices()).toBe(0);
    await sync.publishSensors();

    expect(log.mock.calls.map(([message]) => message as string)).toEqual([
      expect.stringContaining('keinen gültigen Kurs'),
      expect.stringContaining('offline'),
      expect.stringContaining('Sensoren konnten nicht aktualisiert werden'),
    ]);
  });

  it('nutzt console.warn als Standard-Log und überspringt parallele Läufe', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetchFn = vi.fn<FetchFn>(async () => json({}, 500));
    const sync = new HomeAssistantSync(depot, new HomeAssistantClient('t', 'http://ha', fetchFn), {
      publishSensors: true,
    });
    await Promise.all([sync.publishSensors(), sync.publishSensors()]);
    expect(fetchFn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});

describe('Sensoren je Position', () => {
  interface Posted {
    state: number | string;
    attributes: Record<string, unknown>;
  }

  /** Fake-HA: merkt sich gesetzte Zustände und liefert sie unter GET /states zurück. */
  function fakeHa(existing: string[] = []) {
    const states = new Map<string, Posted>(
      existing.map((id) => [id, { state: 1, attributes: {} }]),
    );
    const posts: string[] = [];
    const fetchFn: FetchFn = async (url, init) => {
      const path = String(url).replace('http://ha', '');
      if (init?.method === 'POST') {
        const id = path.split('/').at(-1)!;
        posts.push(id);
        states.set(id, JSON.parse(String(init.body)) as Posted);
        return json({});
      }
      if (path === '/states') return json([...states.keys()].map((entity_id) => ({ entity_id })));
      return json({}, 404);
    };
    return { states, posts, client: new HomeAssistantClient('t', 'http://ha', fetchFn) };
  }

  it('bildet gültige Entitäts-IDs aus der ISIN', () => {
    expect(positionSensorId('IE00B4L5Y983')).toBe('sensor.ing_depot_kurs_ie00b4l5y983');
    expect(positionSensorId('WKN:A0RPWH')).toBe('sensor.ing_depot_kurs_wkn_a0rpwh');
  });

  it('meldet je Position Kurs, Stück, Wert, Einstand, Gewinn und Depots', async () => {
    // Dieselbe ISIN zusätzlich in einem zweiten Depot
    await depot.importPdf(
      fakePdf(tradeLines({ depot: DEPOT_B, order: '33333333.001' })),
      'kauf-b.pdf',
    );
    depot.addPrice(ISIN, { price: 60, date: '2026-07-01' });
    const ha = fakeHa();

    await new HomeAssistantSync(depot, ha.client, {
      publishSensors: false,
      publishPositionSensors: true,
    }).publishSensors();

    // Nur der Positions-Sensor, keine Gesamtkennzahlen
    expect(ha.posts).toEqual(['sensor.ing_depot_kurs_ie00b4l5y983']);
    const sensor = ha.states.get('sensor.ing_depot_kurs_ie00b4l5y983')!;
    expect(sensor.state).toBe(60);
    expect(sensor.attributes).toMatchObject({
      friendly_name: 'ING Depot Kurs iShs Core MSCI World U.ETF',
      unit_of_measurement: '€',
      device_class: 'monetary',
      isin: ISIN,
      stueck: 6,
      wert: 360,
      einstand: 346.56,
      gewinn: 13.44,
      gewinn_prozent: 3.88,
      kursdatum: '2026-07-01',
      stand: '2026-07-01',
    });
    expect(sensor.attributes['depots']).toHaveLength(2);
  });

  it('setzt Sensoren nicht mehr gehaltener Positionen auf „unavailable“', async () => {
    const ha = fakeHa(['sensor.ing_depot_kurs_de0002635307', 'sensor.ing_depot_wert']);
    const sync = new HomeAssistantSync(depot, ha.client, {
      publishSensors: true,
      publishPositionSensors: true,
    });

    await sync.publishSensors();
    expect(ha.states.get('sensor.ing_depot_kurs_de0002635307')!.state).toBe('unavailable');
    expect(ha.states.get('sensor.ing_depot_kurs_ie00b4l5y983')!.state).toBe(56.768);
    expect(ha.states.get('sensor.ing_depot_wert')!.state).not.toBe('unavailable');

    // Alles verkauft: auch dieser Sensor wird „unavailable“
    await depot.importPdf(
      fakePdf(tradeLines({ kind: 'Verkauf', order: '44444444.001', date: '20.06.2026' })),
      'verkauf.pdf',
    );
    await sync.publishSensors();
    expect(ha.states.get('sensor.ing_depot_kurs_ie00b4l5y983')!.state).toBe('unavailable');
  });

  it('meldet keine Positions-Sensoren, wenn abgeschaltet', async () => {
    const ha = fakeHa();
    await new HomeAssistantSync(depot, ha.client, { publishSensors: true }).publishSensors();
    expect(ha.posts.some((id) => id.startsWith('sensor.ing_depot_kurs_'))).toBe(false);
  });

  it('wirft bei Fehlern der Zustandsliste', async () => {
    const client = new HomeAssistantClient('t', 'http://ha', async () => json({}, 500));
    await expect(client.entityIds('sensor.')).rejects.toThrow(/500/);
    const other = new HomeAssistantClient('t', 'http://ha', async () => json({ a: 1 }));
    expect(await other.entityIds('sensor.')).toEqual([]);
  });
});
