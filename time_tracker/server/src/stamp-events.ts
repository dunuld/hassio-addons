import type { Location } from '../../shared/api-types.js';
import { badRequest, notFound } from './http-error.js';
import { isPersonEntity } from './home-assistant.js';
import type { StampAction, StampService } from './services/stamp.service.js';
import type { TimeService } from './services/time.service.js';

/** Event, mit dem Automationen in Home Assistant stempeln. */
export const STAMP_EVENT = 'zeiterfassung_stempeln';

/** Erneutes `umschalten` innerhalb dieser Zeit gilt als Prellen bzw. Doppelklick. */
export const DEBOUNCE_MS = 10_000;

const ACTIONS = new Map<unknown, StampAction>([
  ['kommen', 'in'],
  ['gehen', 'out'],
  ['umschalten', 'toggle'],
]);

const LOCATIONS = new Map<unknown, Location>([
  ['office', 'office'],
  ['home_office', 'home'],
]);

export interface StampEvent {
  person: string;
  action: StampAction;
  location: Location | null;
}

/** Prüft die Event-Daten `{ benutzer, aktion, ort? }`. */
export function parseStampEvent(data: unknown): StampEvent {
  const input = (data ?? {}) as Record<string, unknown>;
  const person = input['benutzer'];
  if (!isPersonEntity(person))
    throw badRequest('benutzer muss eine person-Entität sein, z. B. person.anna');
  const action = ACTIONS.get(input['aktion']);
  if (!action) throw badRequest('aktion muss kommen, gehen oder umschalten sein');
  const ort = input['ort'];
  // Vorlagen in Automationen liefern für „nichts“ oft einen leeren Text.
  if (ort === undefined || ort === null || ort === '') return { person, action, location: null };
  const location = LOCATIONS.get(ort);
  if (!location) throw badRequest('ort muss office oder home_office sein');
  return { person, action, location };
}

export interface StampEventOptions {
  /** Ermittelt die HA-Benutzer-ID einer `person`-Entität */
  userIdOf: (person: string) => Promise<string | null>;
  log?: (message: string) => void;
  /** Uhr für die Entprellung in Millisekunden (Tests) */
  clock?: () => number;
}

/** Führt Stempel-Events nacheinander aus; Fehler landen im Protokoll des Add-ons. */
export class StampEventHandler {
  private queue: Promise<void> = Promise.resolve();
  private readonly lastStamp = new Map<string, number>();
  private readonly log: (message: string) => void;
  private readonly clock: () => number;

  constructor(
    private readonly time: TimeService,
    private readonly stamping: StampService,
    private readonly options: StampEventOptions,
  ) {
    this.log = options.log ?? ((message) => console.log(message));
    this.clock = options.clock ?? (() => performance.now());
  }

  handle(data: unknown): Promise<void> {
    // Es zählt der Zeitpunkt des Events, nicht das Ende der Benutzer-Abfrage.
    const at = { date: this.time.today(), clock: this.time.nowClock(), ms: this.clock() };
    this.queue = this.queue.then(async () => {
      try {
        this.log(`Stempel per Event: ${await this.execute(parseStampEvent(data), at)}`);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        this.log(`Stempel per Event abgelehnt: ${reason}`);
      }
    });
    return this.queue;
  }

  private async execute(
    { person, action, location }: StampEvent,
    at: { date: string; clock: string; ms: number },
  ): Promise<string> {
    const userId = await this.options.userIdOf(person);
    if (!userId) throw notFound(`${person} ist keinem Home-Assistant-Benutzer zugeordnet`);
    const user = this.time.findUser(userId);
    if (!user)
      throw notFound(`${person} hat die Einrichtung der Zeiterfassung noch nicht abgeschlossen`);

    const last = this.lastStamp.get(userId);
    if (action === 'toggle' && last !== undefined && at.ms - last < DEBOUNCE_MS)
      return `${person} – doppelt ausgelöst, ignoriert`;

    const result = this.stamping.automate(user, action, location, at.date, at.clock);
    if (result === 'unchanged')
      return `${person} – bereits ${action === 'in' ? 'eingestempelt' : 'ausgestempelt'}`;
    this.lastStamp.set(userId, at.ms);
    return `${person} – ${result === 'in' ? 'Kommen' : 'Gehen'} ${at.clock}`;
  }
}
