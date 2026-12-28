export type FetchFn = typeof fetch;

/** Der genutzte Teil der WebSocket-Schnittstelle (in Tests ersetzbar). */
export interface Socket {
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  send(data: string): void;
  close(): void;
}

const PERSON_ENTITY = /^person\.[a-z0-9_]+$/;

export const isPersonEntity = (value: unknown): value is string =>
  typeof value === 'string' && PERSON_ENTITY.test(value);

/** HA-Benutzer-ID, die einer `person`-Entität zugeordnet ist; `null` ohne Zuordnung. */
export async function personUserId(
  entity: string,
  token: string,
  fetchFn: FetchFn = fetch,
  baseUrl = 'http://supervisor/core/api',
): Promise<string | null> {
  const res = await fetchFn(`${baseUrl}/states/${entity}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 404) throw new Error(`${entity} gibt es in Home Assistant nicht`);
  if (!res.ok) throw new Error(`Home Assistant antwortet mit ${res.status} für ${entity}`);
  const body = (await res.json()) as { attributes?: { user_id?: unknown } };
  const id = body.attributes?.user_id;
  return typeof id === 'string' && id ? id : null;
}

export interface EventListenerOptions {
  token: string;
  eventType: string;
  onEvent: (data: unknown) => void;
  connect?: () => Socket;
  log?: (message: string) => void;
}

const MIN_RETRY_MS = 5_000;
const MAX_RETRY_MS = 60_000;
/** Abstand der Pings; ohne Antwort bis zum nächsten Ping gilt die Verbindung als tot. */
const PING_MS = 30_000;

/**
 * Hört über die WebSocket-API von Home Assistant (Supervisor-Proxy) auf einen Event-Typ und
 * verbindet sich nach einem Abbruch, z. B. einem Neustart von Home Assistant, selbst neu.
 */
export class HaEventListener {
  private readonly connect: () => Socket;
  private readonly log: (message: string) => void;
  private socket: Socket | null = null;
  private retryTimer: NodeJS.Timeout | undefined;
  private pingTimer: NodeJS.Timeout | undefined;
  private retryMs = MIN_RETRY_MS;
  private nextId = 1;
  private awaitingPong = false;
  /** Unterdrückt wiederholte Meldungen, solange die Verbindung nicht zustande kommt. */
  private reported = false;

  constructor(private readonly options: EventListenerOptions) {
    this.connect =
      options.connect ??
      (() => new WebSocket('ws://supervisor/core/websocket') as unknown as Socket);
    this.log = options.log ?? ((message) => console.log(message));
  }

  start(): void {
    this.nextId = 1;
    this.awaitingPong = false;
    let socket: Socket;
    try {
      socket = this.connect();
    } catch (error) {
      this.disconnected(String(error));
      return;
    }
    this.socket = socket;
    socket.onmessage = ({ data }) => this.receive(socket, data);
    socket.onclose = () => this.disconnected('Verbindung getrennt');
    socket.onerror = () => this.disconnected('Verbindungsfehler');
  }

  stop(): void {
    clearTimeout(this.retryTimer);
    this.release();
  }

  private release(): void {
    clearInterval(this.pingTimer);
    const socket = this.socket;
    this.socket = null;
    if (!socket) return;
    socket.onmessage = null;
    socket.onclose = null;
    // Ein Abbruch während des Verbindungsaufbaus meldet noch einen Fehler.
    socket.onerror = () => undefined;
    socket.close();
  }

  private disconnected(reason: string): void {
    this.release();
    if (!this.reported)
      this.log(`Stempeln per Event nicht verfügbar (${reason}), neuer Versuch läuft …`);
    this.reported = true;
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.start(), this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, MAX_RETRY_MS);
  }

  private receive(socket: Socket, raw: unknown): void {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(String(raw)) as Record<string, unknown>;
    } catch {
      return;
    }
    switch (message['type']) {
      case 'auth_required':
        socket.send(JSON.stringify({ type: 'auth', access_token: this.options.token }));
        break;
      case 'auth_invalid':
        this.disconnected('Anmeldung abgelehnt');
        break;
      case 'auth_ok':
        socket.send(
          JSON.stringify({
            id: this.nextId++,
            type: 'subscribe_events',
            event_type: this.options.eventType,
          }),
        );
        break;
      case 'result':
        if (message['success'] !== true) {
          this.disconnected('Event konnte nicht abonniert werden');
          break;
        }
        this.retryMs = MIN_RETRY_MS;
        this.reported = false;
        this.log(`Stempeln per Event „${this.options.eventType}“ ist bereit`);
        clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => this.ping(socket), PING_MS);
        break;
      case 'pong':
        this.awaitingPong = false;
        break;
      case 'event':
        this.options.onEvent((message['event'] as { data?: unknown } | undefined)?.data);
        break;
    }
  }

  private ping(socket: Socket): void {
    if (this.awaitingPong) {
      this.disconnected('keine Antwort');
      return;
    }
    this.awaitingPong = true;
    socket.send(JSON.stringify({ id: this.nextId++, type: 'ping' }));
  }
}
