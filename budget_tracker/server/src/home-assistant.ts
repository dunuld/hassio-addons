import type { Database } from './db/database.js';
import { monthEnd } from './month.js';
import { ReportService } from './services/report.service.js';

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

  async setState(
    entity: string,
    state: number,
    attributes: Record<string, unknown>,
  ): Promise<void> {
    const res = await this.request(`/states/${entity}`, {
      method: 'POST',
      body: JSON.stringify({ state, attributes }),
    });
    if (!res.ok) throw new Error(`Home Assistant antwortet mit ${res.status} für ${entity}`);
  }

  /** Entfernt eine Entität; eine bereits fehlende (404) gilt als entfernt. */
  async removeState(entity: string): Promise<void> {
    const res = await this.request(`/states/${entity}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) {
      throw new Error(`Home Assistant antwortet mit ${res.status} für ${entity}`);
    }
  }
}

/** Präfix aller Entitäten des Add-ons. */
export const ENTITY_PREFIX = 'sensor.haushaltsbuch_';

export interface SensorState {
  entity: string;
  state: number;
  attributes: Record<string, unknown>;
}

const euros = (cents: number): number => cents / 100;

const money = (name: string, icon: string, extra: Record<string, unknown>) => ({
  friendly_name: `Haushaltsbuch ${name}`,
  unit_of_measurement: '€',
  device_class: 'monetary',
  icon,
  ...extra,
});

/** Kennung eines Kontos in der Entität: letzte vier Ziffern der IBAN, bei Doppelungen die IBAN. */
function accountKeys(ibans: string[]): Map<string, string> {
  const short = (iban: string) => iban.slice(-4).toLowerCase();
  const counts = new Map<string, number>();
  for (const iban of ibans) counts.set(short(iban), (counts.get(short(iban)) ?? 0) + 1);
  return new Map(
    ibans.map((iban) => [
      iban,
      counts.get(short(iban))! > 1
        ? iban.toLowerCase().replace(/[^a-z0-9]/g, '')
        : short(iban).replace(/[^a-z0-9]/g, '_'),
    ]),
  );
}

/**
 * Zustände aller Sensoren: Ausgaben, Einnahmen und Saldo des jüngsten importierten Monats
 * (Konten, die in „Alle Konten“ einfließen) sowie der Kontostand je Konto laut jüngstem Auszug.
 */
export function sensorStates(db: Database): SensorState[] {
  const states: SensorState[] = [];

  const latest = db
    .prepare(
      `SELECT s.year, s.month FROM statements s JOIN accounts a ON a.id = s.account_id
        WHERE a.include_in_reports = 1
        ORDER BY s.year DESC, s.month DESC LIMIT 1`,
    )
    .get();
  if (latest) {
    const year = Number(latest['year']);
    const month = Number(latest['month']);
    const report = new ReportService(db).monthly(year, month);
    const monat = `${year}-${String(month).padStart(2, '0')}`;
    const totals: [string, string, string, number][] = [
      ['ausgaben_monat', 'Ausgaben im Monat', 'mdi:cash-minus', -report.expenseCents],
      ['einnahmen_monat', 'Einnahmen im Monat', 'mdi:cash-plus', report.incomeCents],
      ['saldo_monat', 'Saldo im Monat', 'mdi:scale-balance', report.balanceCents],
    ];
    for (const [id, name, icon, cents] of totals) {
      states.push({
        entity: `${ENTITY_PREFIX}${id}`,
        state: euros(cents),
        attributes: money(name, icon, { monat }),
      });
    }
  }

  const accounts = db
    .prepare(
      `SELECT a.iban, a.name, s.closing_cents, s.year, s.month
         FROM accounts a
         JOIN statements s ON s.id = (
           SELECT s2.id FROM statements s2 WHERE s2.account_id = a.id
            ORDER BY s2.year DESC, s2.month DESC LIMIT 1)
        ORDER BY a.sort, a.id`,
    )
    .all();
  const keys = accountKeys(accounts.map((row) => String(row['iban'])));
  for (const row of accounts) {
    const iban = String(row['iban']);
    const year = Number(row['year']);
    const month = Number(row['month']);
    states.push({
      entity: `${ENTITY_PREFIX}kontostand_${keys.get(iban)!}`,
      state: euros(Number(row['closing_cents'])),
      attributes: money(`Kontostand ${String(row['name'])}`, 'mdi:bank', {
        stand: monthEnd(year, month),
        iban,
      }),
    });
  }
  return states;
}

export interface HomeAssistantSyncOptions {
  log?: (message: string) => void;
}

/**
 * Veröffentlicht die Kennzahlen als Sensoren und entfernt Sensoren, die es nicht mehr gibt
 * (z. B. nach dem Löschen eines Kontos oder aller Auszüge).
 */
export class HomeAssistantSync {
  private readonly log: (message: string) => void;
  private running: Promise<void> | null = null;
  private again = false;
  /** In diesem Lauf des Add-ons gemeldete Entitäten. */
  private readonly published = new Set<string>();

  constructor(
    private readonly db: Database,
    private readonly client: HomeAssistantClient,
    options: HomeAssistantSyncOptions = {},
  ) {
    this.log = options.log ?? ((message) => console.warn(message));
  }

  /** Aktualisiert alle Sensoren; Aufrufe während eines Laufs werden zu einem weiteren gebündelt. */
  publish(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        await this.publishOnce();
      } while (this.again);
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async publishOnce(): Promise<void> {
    try {
      const states = sensorStates(this.db);
      const current = new Set(states.map((s) => s.entity));
      for (const { entity, state, attributes } of states) {
        await this.client.setState(entity, state, attributes);
        this.published.add(entity);
      }
      for (const entity of [...this.published]) {
        if (current.has(entity)) continue;
        await this.client.removeState(entity);
        this.published.delete(entity);
      }
    } catch (error) {
      this.log(`Sensoren konnten nicht aktualisiert werden: ${String(error)}`);
    }
  }
}
