import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** IP des Home-Assistant-Ingress-Proxys (Supervisor-Netz). */
export const INGRESS_PROXY_IP = '172.30.32.2';

export interface ServerConfig {
  port: number;
  host: string;
  addonMode: boolean;
  dataDir: string;
  dbPath: string;
  uploadsDir: string;
  staticDir: string;
  /** `null` = kein IP-Filter (lokale Entwicklung) */
  allowedIps: string[] | null;
  version: string;
  /** Kennzahlen als Sensoren an Home Assistant melden */
  publishSensors: boolean;
  /** Token für die Supervisor-API; fehlt außerhalb von Home Assistant */
  supervisorToken: string | null;
}

/** Vom Nutzer im Tab „Konfiguration“ gesetzte Add-on-Optionen (`/data/options.json`). */
export interface AddonOptions {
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
 * ADDON_MODE, PORT, HOST, DATA_DIR, DB_PATH, STATIC_DIR, ALLOWED_IPS (Komma-getrennt),
 * SUPERVISOR_TOKEN. Im Addon-Modus sind nur der Ingress-Proxy und Loopback erlaubt; ob Sensoren
 * gemeldet werden, kommt dort aus den Add-on-Optionen.
 */
export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  options?: AddonOptions,
): ServerConfig {
  const addonMode = isTrue(env['ADDON_MODE']);
  const dataDir = resolve(env['DATA_DIR'] ?? (addonMode ? '/data' : '.data'));
  const addon = options ?? (addonMode ? readAddonOptions(dataDir) : {});
  const supervisorToken = env['SUPERVISOR_TOKEN']?.trim() || null;
  const explicitIps = env['ALLOWED_IPS']
    ?.split(',')
    .map((ip) => ip.trim())
    .filter(Boolean);

  return {
    port: Number(env['PORT'] ?? 8099),
    host: env['HOST'] ?? (addonMode ? '0.0.0.0' : '127.0.0.1'),
    addonMode,
    dataDir,
    dbPath: env['DB_PATH'] ? resolve(env['DB_PATH']) : join(dataDir, 'budget.db'),
    uploadsDir: join(dataDir, 'uploads'),
    staticDir: resolve(env['STATIC_DIR'] ?? 'dist/BudgetTracker/browser'),
    allowedIps: explicitIps?.length
      ? explicitIps
      : addonMode
        ? [INGRESS_PROXY_IP, '127.0.0.1', '::1']
        : null,
    version: readVersion(),
    publishSensors: supervisorToken !== null && addon.publish_sensors !== false,
    supervisorToken,
  };
}
