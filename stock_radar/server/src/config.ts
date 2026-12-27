import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** IP des Home-Assistant-Ingress-Proxys (Supervisor-Netz). */
export const INGRESS_PROXY_IP = '172.30.32.2';

export interface ServerConfig {
  port: number;
  host: string;
  addonMode: boolean;
  /** Persistentes Datenverzeichnis (im Add-on: /data) */
  dataDir: string;
  staticDir: string;
  /** `null` = kein IP-Filter (lokale Entwicklung) */
  allowedIps: string[] | null;
  version: string;
  /** Token für die Supervisor-API; fehlt außerhalb von Home Assistant */
  supervisorToken: string | null;
  /** Abstand der Prüfläufe in Minuten */
  scanIntervalMinutes: number;
  /** Ab diesem Score wird eine Chance gemeldet */
  minScore: number;
  /** Mindestabstand zwischen zwei Meldungen zum selben Wert (Tage) */
  cooldownDays: number;
  /** Benachrichtigung in der HA-Seitenleiste */
  persistentNotification: boolean;
  /** Zusätzlicher Notify-Dienst, z. B. `notify.mobile_app_handy` */
  notifyService: string | null;
  /** Sensor `sensor.aktienradar_chancen` veröffentlichen */
  publishSensors: boolean;
}

/** Vom Nutzer im Tab „Konfiguration“ gesetzte Add-on-Optionen (`/data/options.json`). */
export interface AddonOptions {
  scan_interval?: number;
  min_score?: number;
  alert_cooldown_days?: number;
  persistent_notification?: boolean;
  notify_service?: string;
  publish_sensors?: boolean;
}

export function readAddonOptions(dataDir: string): AddonOptions {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(dataDir, 'options.json'), 'utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as AddonOptions) : {};
  } catch {
    return {};
  }
}

/** Ganzzahl im Bereich [min, max]; sonst der Standardwert. */
function intOption(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value ?? fallback);
  return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

const isTrue = (value: string | undefined): boolean =>
  value !== undefined && ['1', 'true', 'yes'].includes(value.toLowerCase());

function readVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/**
 * Konfiguration aus Umgebungsvariablen:
 * ADDON_MODE, PORT, HOST, DATA_DIR, STATIC_DIR, ALLOWED_IPS (Komma-getrennt), SUPERVISOR_TOKEN,
 * SCAN_INTERVAL, MIN_SCORE. Im Addon-Modus sind nur der Ingress-Proxy und Loopback erlaubt;
 * die übrigen Einstellungen kommen dort aus den Add-on-Optionen.
 */
export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  options?: AddonOptions,
): ServerConfig {
  const addonMode = isTrue(env['ADDON_MODE']);
  const explicitIps = env['ALLOWED_IPS']
    ?.split(',')
    .map((ip) => ip.trim())
    .filter(Boolean);
  const dataDir = resolve(env['DATA_DIR'] ?? (addonMode ? '/data' : '.data'));
  const addon = options ?? (addonMode ? readAddonOptions(dataDir) : {});
  const supervisorToken = env['SUPERVISOR_TOKEN']?.trim() || null;
  const notifyService = (addon.notify_service ?? '').trim();

  return {
    port: Number(env['PORT'] ?? 8099),
    host: env['HOST'] ?? (addonMode ? '0.0.0.0' : '127.0.0.1'),
    addonMode,
    dataDir,
    staticDir: resolve(env['STATIC_DIR'] ?? 'dist/StockRadar/browser'),
    allowedIps: explicitIps?.length
      ? explicitIps
      : addonMode
        ? [INGRESS_PROXY_IP, '127.0.0.1', '::1']
        : null,
    version: readVersion(),
    supervisorToken,
    scanIntervalMinutes: intOption(env['SCAN_INTERVAL'] ?? addon.scan_interval, 60, 15, 1440),
    minScore: intOption(env['MIN_SCORE'] ?? addon.min_score, 70, 50, 100),
    cooldownDays: intOption(addon.alert_cooldown_days, 7, 1, 90),
    persistentNotification: supervisorToken !== null && addon.persistent_notification !== false,
    notifyService:
      supervisorToken !== null && /^(notify\.)?[a-z0-9_]+$/.test(notifyService)
        ? notifyService
        : null,
    publishSensors: supervisorToken !== null && addon.publish_sensors !== false,
  };
}
