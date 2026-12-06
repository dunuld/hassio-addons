import { zonedClockTime, zonedIsoDate } from '../../shared/time-calc.js';

export type FetchFn = typeof fetch;

/** Herkunft der verwendeten Zeitzone, in Reihenfolge der Priorität. */
export type TimeZoneSource = 'supervisor' | 'TZ' | 'system';

export interface ResolvedTimeZone {
  timeZone: string;
  source: TimeZoneSource;
}

export interface ResolveTimeZoneOptions {
  env?: NodeJS.ProcessEnv;
  fetchFn?: FetchFn;
  /** Supervisor-Endpunkt mit `data.timezone` */
  supervisorUrl?: string;
  log?: (message: string) => void;
}

/** `true`, wenn `timeZone` eine von `Intl` unterstützte IANA-Zeitzone ist. */
export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Zeitzone der Node-Laufzeit (berücksichtigt `TZ`, sonst UTC bzw. Systemzeit). */
export function systemTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

async function supervisorTimeZone(
  token: string,
  url: string,
  fetchFn: FetchFn,
): Promise<string | null> {
  const res = await fetchFn(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) throw new Error(`Supervisor antwortet mit ${res.status}`);
  const body = (await res.json()) as { data?: { timezone?: unknown } };
  const timeZone = body.data?.timezone;
  return typeof timeZone === 'string' && timeZone ? timeZone : null;
}

/**
 * Ermittelt die Zeitzone für „heute“/„jetzt“: Home-Assistant-Konfiguration über die
 * Supervisor-API (nur mit `SUPERVISOR_TOKEN`) → Umgebungsvariable `TZ` → Laufzeit-Zeitzone.
 * Fehler beim Abruf werden geloggt und führen zum nächsten Fallback, nie zum Abbruch.
 */
export async function resolveTimeZone(
  options: ResolveTimeZoneOptions = {},
): Promise<ResolvedTimeZone> {
  const env = options.env ?? process.env;
  const log = options.log ?? ((message: string) => console.warn(message));

  const token = env['SUPERVISOR_TOKEN'];
  if (token) {
    try {
      const timeZone = await supervisorTimeZone(
        token,
        options.supervisorUrl ?? 'http://supervisor/info',
        options.fetchFn ?? fetch,
      );
      if (timeZone && isValidTimeZone(timeZone)) return { timeZone, source: 'supervisor' };
      log(`Supervisor liefert keine gültige Zeitzone (${String(timeZone)}), nutze Fallback.`);
    } catch (error) {
      log(`Zeitzone konnte nicht vom Supervisor gelesen werden: ${String(error)}`);
    }
  }

  const tz = env['TZ']?.trim();
  if (tz) {
    if (isValidTimeZone(tz)) return { timeZone: tz, source: 'TZ' };
    log(`Umgebungsvariable TZ="${tz}" ist keine gültige Zeitzone, nutze Systemzeitzone.`);
  }
  return { timeZone: systemTimeZone(), source: 'system' };
}

/** Zeile für das Start-Log: Zeitzone, Quelle und aktuelle lokale Zeit in dieser Zone. */
export function describeTimeZone(resolved: ResolvedTimeZone, now: Date = new Date()): string {
  const source = { supervisor: 'Home Assistant', TZ: 'Umgebungsvariable TZ', system: 'System' }[
    resolved.source
  ];
  return (
    `Zeitzone: ${resolved.timeZone} (Quelle: ${source}), ` +
    `lokale Zeit: ${zonedIsoDate(now, resolved.timeZone)} ${zonedClockTime(now, resolved.timeZone)}, ` +
    `TZ=${process.env['TZ'] ?? '(nicht gesetzt)'}, Node-Zeitzone: ${systemTimeZone()}`
  );
}
