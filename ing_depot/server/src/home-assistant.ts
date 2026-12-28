import type { Overview, Position } from '../../shared/api-types.js';
import type { DepotService, RecentGain } from './depot.service.js';

export type FetchFn = typeof fetch;

/** Zugriff auf die Home-Assistant-Core-API über den Supervisor-Proxy. */
export class HomeAssistantClient {
  constructor(
    private readonly token: string,
    private readonly baseUrl = 'http://supervisor/core/api',
    private readonly fetchFn: FetchFn = fetch,
  ) {}

  private request(path: string, init: RequestInit = {}): Promise<Response> {
    return this.fetchFn(`${this.baseUrl}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
  }

  /** Zustand einer Entität als Zahl; `null`, wenn sie fehlt oder keinen Zahlenwert hat. */
  async numericState(entity: string): Promise<number | null> {
    const res = await this.request(`/states/${entity}`);
    if (!res.ok) return null;
    const body = (await res.json()) as { state?: unknown };
    const value = Number(body.state);
    return body.state !== '' && Number.isFinite(value) ? value : null;
  }

  /** IDs aller Entitäten, deren ID mit `prefix` beginnt (z. B. `sensor.ing_depot_kurs_`). */
  async entityIds(prefix: string): Promise<string[]> {
    const res = await this.request('/states');
    if (!res.ok) throw new Error(`Home Assistant antwortet mit ${res.status} für /states`);
    const body = (await res.json()) as unknown;
    if (!Array.isArray(body)) return [];
    return body
      .map((entry) => (entry as { entity_id?: unknown }).entity_id)
      .filter((id): id is string => typeof id === 'string' && id.startsWith(prefix));
  }

  async setState(
    entity: string,
    state: number | string,
    attributes: Record<string, unknown>,
  ): Promise<void> {
    const res = await this.request(`/states/${entity}`, {
      method: 'POST',
      body: JSON.stringify({ state, attributes }),
    });
    if (!res.ok) throw new Error(`Home Assistant antwortet mit ${res.status} für ${entity}`);
  }
}

const euros = (cents: number): number => cents / 100;

interface SensorDefinition {
  id: string;
  name: string;
  icon: string;
  unit: '€' | '%';
  /** `null` = Sensor nicht aktualisieren, `unknown` = derzeit kein Wert */
  value: (overview: Overview, week: RecentGain) => number | 'unknown' | null;
  /** Zusätzliche Attribute des Sensors */
  attributes?: (overview: Overview, week: RecentGain) => Record<string, unknown>;
}

/** Zeitraum der Sensoren `kursgewinn_7_tage` und `kursgewinn_7_tage_prozent` */
const WEEK_DAYS = 7;

const weekAttributes = (week: RecentGain): Record<string, unknown> => ({
  seit: week.from,
  ohne_kurs: week.excluded,
});

/** Sensoren, die das Add-on in Home Assistant bereitstellt (`sensor.ing_depot_<id>`). */
export const SENSORS: SensorDefinition[] = [
  { id: 'wert', name: 'Depotwert', icon: 'mdi:bank', unit: '€', value: (o) => euros(o.valueCents) },
  {
    id: 'investiert_jahr',
    name: 'Investiert im Jahr',
    icon: 'mdi:cash-plus',
    unit: '€',
    value: (o) => euros(o.investedGrossCents),
  },
  {
    id: 'investiert_netto_jahr',
    name: 'Netto investiert im Jahr',
    icon: 'mdi:cash-sync',
    unit: '€',
    value: (o) => euros(o.investedNetCents),
  },
  {
    id: 'realisierte_gewinne_jahr',
    name: 'Realisierte Gewinne im Jahr',
    icon: 'mdi:cash-check',
    unit: '€',
    value: (o) => euros(o.realizedCents),
  },
  {
    id: 'dividenden_jahr',
    name: 'Dividenden im Jahr (netto)',
    icon: 'mdi:cash-multiple',
    unit: '€',
    value: (o) => euros(o.dividendsNetCents),
  },
  {
    id: 'kursgewinn',
    name: 'Kursgewinn seit Kauf',
    icon: 'mdi:trending-up',
    unit: '€',
    value: (o) => euros(o.gainCents),
  },
  {
    id: 'kursgewinn_prozent',
    name: 'Kursgewinn seit Kauf (%)',
    icon: 'mdi:percent',
    unit: '%',
    value: (o) => o.gainPct,
  },
  {
    id: 'kursgewinn_jahr',
    name: 'Kursgewinn seit Jahresbeginn',
    icon: 'mdi:chart-line',
    unit: '€',
    value: (o) => euros(o.ytdGainCents),
  },
  {
    id: 'kursgewinn_jahr_prozent',
    name: 'Kursgewinn seit Jahresbeginn (%)',
    icon: 'mdi:percent',
    unit: '%',
    value: (o) => o.ytdGainPct,
  },
  // Gleitender Zeitraum: Ein stehen gebliebener alter Wert wäre falsch, daher `unknown`
  {
    id: 'kursgewinn_7_tage',
    name: 'Kursgewinn 7 Tage',
    icon: 'mdi:calendar-week',
    unit: '€',
    value: (_, week) => (week.gainCents === null ? 'unknown' : euros(week.gainCents)),
    attributes: (_, week) => ({ prozent: week.gainPct, ...weekAttributes(week) }),
  },
  {
    id: 'kursgewinn_7_tage_prozent',
    name: 'Kursgewinn 7 Tage (%)',
    icon: 'mdi:percent',
    unit: '%',
    value: (_, week) => week.gainPct ?? 'unknown',
    attributes: (_, week) => weekAttributes(week),
  },
  {
    id: 'interner_zinsfuss',
    name: 'Interner Zinsfuß',
    icon: 'mdi:finance',
    unit: '%',
    value: (o) => o.irr.total.pct,
    // Unter einem Jahr gilt der Wert für den Zeitraum und nicht pro Jahr
    attributes: (o) => ({ seit: o.irr.total.from, pro_jahr: o.irr.total.annualized }),
  },
  {
    id: 'interner_zinsfuss_jahr',
    name: 'Interner Zinsfuß im Jahr',
    icon: 'mdi:finance',
    unit: '%',
    value: (o) => o.irr.year.pct,
    attributes: (o) => ({ seit: o.irr.year.from, pro_jahr: o.irr.year.annualized }),
  },
];

/** Präfix der Sensoren je Position: `sensor.ing_depot_kurs_<isin>`. */
export const POSITION_SENSOR_PREFIX = 'sensor.ing_depot_kurs_';

/** Entitäts-ID des Sensors einer Position, z. B. `sensor.ing_depot_kurs_ie00b4l5y983`. */
export function positionSensorId(isin: string): string {
  const slug = isin
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${POSITION_SENSOR_PREFIX}${slug}`;
}

/** Zustand und Attribute des Sensors einer gehaltenen Position (alle Depots zusammen). */
export function positionSensorState(
  position: Position,
  depots: string[],
  asOf: string,
): { state: number | string; attributes: Record<string, unknown> } {
  return {
    state: position.price ?? 'unknown',
    attributes: {
      friendly_name: `ING Depot Kurs ${position.name}`,
      unit_of_measurement: '€',
      device_class: 'monetary',
      icon: 'mdi:chart-line',
      isin: position.isin,
      name: position.name,
      stueck: position.quantity,
      wert: euros(position.valueCents),
      einstand: euros(position.costCents),
      gewinn: euros(position.gainCents),
      gewinn_prozent: position.gainPct,
      kursdatum: position.priceDate,
      depots,
      stand: asOf,
    },
  };
}

export interface HomeAssistantSyncOptions {
  publishSensors: boolean;
  /** Je gehaltener Position einen Sensor `sensor.ing_depot_kurs_<isin>` melden */
  publishPositionSensors?: boolean;
  log?: (message: string) => void;
}

/**
 * Hält Home Assistant und das Depot synchron: liest Kurse aus hinterlegten Entitäten und
 * veröffentlicht die Kennzahlen des laufenden Jahres als Sensoren.
 */
export class HomeAssistantSync {
  private readonly log: (message: string) => void;
  private publishing = false;

  constructor(
    private readonly depot: DepotService,
    private readonly client: HomeAssistantClient,
    private readonly options: HomeAssistantSyncOptions,
  ) {
    this.log = options.log ?? ((message) => console.warn(message));
  }

  /** Übernimmt die aktuellen Kurse aller Wertpapiere mit hinterlegter HA-Entität. */
  async refreshPrices(): Promise<number> {
    let updated = 0;
    for (const { isin, entity } of this.depot.priceEntities()) {
      try {
        const price = await this.client.numericState(entity);
        if (price === null || price <= 0) {
          this.log(`Kurs-Entität ${entity} liefert keinen gültigen Kurs.`);
          continue;
        }
        this.depot.addPrice(isin, { price }, 'ha');
        updated++;
      } catch (error) {
        this.log(`Kurs aus ${entity} konnte nicht gelesen werden: ${String(error)}`);
      }
    }
    return updated;
  }

  async publishSensors(): Promise<void> {
    if (!(this.options.publishSensors || this.options.publishPositionSensors) || this.publishing) {
      return;
    }
    this.publishing = true;
    try {
      const overview = this.depot.overview();
      const week = this.depot.recentGain(WEEK_DAYS);
      for (const sensor of this.options.publishSensors ? SENSORS : []) {
        const value = sensor.value(overview, week);
        if (value === null) continue;
        await this.client.setState(`sensor.ing_depot_${sensor.id}`, value, {
          friendly_name: `ING Depot ${sensor.name}`,
          unit_of_measurement: sensor.unit,
          icon: sensor.icon,
          ...(sensor.unit === '€' ? { device_class: 'monetary' } : {}),
          stand: overview.asOf,
          ...sensor.attributes?.(overview, week),
        });
      }
      if (this.options.publishPositionSensors) await this.publishPositionSensors(overview);
    } catch (error) {
      this.log(`Sensoren konnten nicht aktualisiert werden: ${String(error)}`);
    } finally {
      this.publishing = false;
    }
  }

  /**
   * Ein Sensor je gehaltener Position; Positionen mit derselben ISIN in mehreren Depots sind
   * zusammengefasst (Attribut `depots`). Sensoren nicht mehr gehaltener Positionen – auch aus
   * früheren Läufen vor einem Neustart – werden per Abgleich mit Home Assistant auf
   * `unavailable` gesetzt.
   */
  private async publishPositionSensors(overview: Overview): Promise<void> {
    const held = overview.positions.filter((p) => p.quantity > 0);
    const depotsByIsin = new Map<string, string[]>();
    for (const depot of this.depot.listDepots()) {
      for (const position of this.depot.overview(undefined, depot.id).positions) {
        if (position.quantity <= 0) continue;
        const names = depotsByIsin.get(position.isin) ?? [];
        names.push(depot.displayName);
        depotsByIsin.set(position.isin, names);
      }
    }

    const current = new Set<string>();
    for (const position of held) {
      const entity = positionSensorId(position.isin);
      current.add(entity);
      const { state, attributes } = positionSensorState(
        position,
        depotsByIsin.get(position.isin) ?? [],
        overview.asOf,
      );
      await this.client.setState(entity, state, attributes);
    }

    for (const entity of await this.client.entityIds(POSITION_SENSOR_PREFIX)) {
      if (current.has(entity)) continue;
      await this.client.setState(entity, 'unavailable', {
        friendly_name: `ING Depot ${entity.slice(POSITION_SENSOR_PREFIX.length).toUpperCase()}`,
        icon: 'mdi:chart-line',
        stand: overview.asOf,
      });
    }
  }

  /** Kurse lesen, danach Sensoren veröffentlichen. */
  async sync(): Promise<void> {
    await this.refreshPrices();
    await this.publishSensors();
  }
}
