import type { Alert, WatchlistEntry } from '../../shared/api-types.js';

export type FetchFn = typeof fetch;

/** Zugriff auf die Home-Assistant-Core-API über den Supervisor-Proxy. */
export class HomeAssistantClient {
  constructor(
    private readonly token: string,
    private readonly baseUrl = 'http://supervisor/core/api',
    private readonly fetchFn: FetchFn = fetch,
  ) {}

  private async post(path: string, body: unknown): Promise<void> {
    const res = await this.fetchFn(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Home Assistant antwortet mit ${res.status} für ${path}`);
  }

  callService(domain: string, service: string, data: Record<string, unknown>): Promise<void> {
    return this.post(`/services/${domain}/${service}`, data);
  }

  fireEvent(type: string, data: Record<string, unknown>): Promise<void> {
    return this.post(`/events/${type}`, data);
  }

  setState(entity: string, state: number, attributes: Record<string, unknown>): Promise<void> {
    return this.post(`/states/${entity}`, { state, attributes });
  }
}

/** Name des Ereignisses, das bei jeder neuen Chance ausgelöst wird (für Automationen) */
export const OPPORTUNITY_EVENT = 'stock_radar_opportunity';

export interface NotifierOptions {
  /** Benachrichtigung in der HA-Seitenleiste anlegen */
  persistentNotification: boolean;
  /** Zusätzlicher Notify-Dienst, z. B. `notify.mobile_app_handy`; `null` = keiner */
  notifyService: string | null;
  publishSensors: boolean;
  minScore: number;
  log?: (message: string) => void;
}

const formatPrice = (price: number, currency: string): string =>
  `${price.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`.trim();

/** Text einer Meldung (Markdown, für Benachrichtigungen). */
export function alertMessage(alert: Alert): string {
  const signals = alert.signals.length ? alert.signals.join(', ') : 'keine Einzelsignale';
  return (
    `**${alert.name}** (${alert.symbol}) – Score ${alert.score}/100 bei ` +
    `${formatPrice(alert.price, alert.currency)}.\nSignale: ${signals}.\n\n` +
    '_Technische Auswertung, keine Anlageberatung._'
  );
}

/** Leitet Meldungen und den Stand der Watchlist an Home Assistant weiter. */
export class HomeAssistantNotifier {
  private readonly log: (message: string) => void;

  constructor(
    private readonly client: HomeAssistantClient,
    private readonly options: NotifierOptions,
  ) {
    this.log = options.log ?? ((message) => console.warn(message));
  }

  async notify(alert: Alert): Promise<void> {
    const title = `Aktienradar: Chance bei ${alert.name}`;
    const message = alertMessage(alert);
    const tasks: [string, () => Promise<void>][] = [
      [
        'Ereignis',
        () =>
          this.client.fireEvent(OPPORTUNITY_EVENT, {
            symbol: alert.symbol,
            name: alert.name,
            score: alert.score,
            price: alert.price,
            currency: alert.currency,
            date: alert.date,
            signals: alert.signals,
          }),
      ],
    ];
    if (this.options.persistentNotification) {
      tasks.push([
        'Benachrichtigung',
        () =>
          this.client.callService('persistent_notification', 'create', {
            title,
            message,
            notification_id: `stock_radar_${alert.symbol.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
          }),
      ]);
    }
    const service = this.options.notifyService;
    if (service) {
      const name = service.replace(/^notify\./, '');
      tasks.push([
        `Dienst notify.${name}`,
        () =>
          this.client.callService('notify', name, {
            title,
            message: message.replace(/[*_]/g, ''),
          }),
      ]);
    }
    for (const [label, task] of tasks) {
      try {
        await task();
      } catch (error) {
        this.log(`${label} für ${alert.symbol} fehlgeschlagen: ${String(error)}`);
      }
    }
  }

  /** Sensor `sensor.aktienradar_chancen`: Anzahl Kürzel über dem Mindest-Score, Top 5 als Attribut */
  async publish(entries: WatchlistEntry[]): Promise<void> {
    if (!this.options.publishSensors) return;
    const analysed = entries.filter((e) => e.analysis !== null);
    const hits = analysed.filter((e) => e.analysis!.score >= this.options.minScore);
    const top = [...analysed]
      .sort((a, b) => b.analysis!.score - a.analysis!.score)
      .slice(0, 5)
      .map((e) => ({ symbol: e.symbol, name: e.name, score: e.analysis!.score }));
    try {
      await this.client.setState('sensor.aktienradar_chancen', hits.length, {
        friendly_name: 'Aktienradar Chancen',
        icon: 'mdi:radar',
        unit_of_measurement: 'Werte',
        state_class: 'measurement',
        min_score: this.options.minScore,
        symbols: hits.map((e) => e.symbol),
        top,
      });
    } catch (error) {
      this.log(`Sensor konnte nicht aktualisiert werden: ${String(error)}`);
    }
  }
}
