import { mkdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { HomeAssistantClient, HomeAssistantNotifier } from './home-assistant.js';
import { YahooClient } from './market/yahoo.js';
import { Scanner } from './scanner.js';
import { openDatabase, RadarStore } from './store.js';

const config = loadConfig();
mkdirSync(config.dataDir, { recursive: true });

const store = new RadarStore(openDatabase(join(config.dataDir, 'stock_radar.db')));
const yahoo = new YahooClient();
const notifier = config.supervisorToken
  ? new HomeAssistantNotifier(new HomeAssistantClient(config.supervisorToken), {
      persistentNotification: config.persistentNotification,
      notifyService: config.notifyService,
      publishSensors: config.publishSensors,
      minScore: config.minScore,
    })
  : null;
const scanner = new Scanner(store, yahoo, {
  intervalMinutes: config.scanIntervalMinutes,
  minScore: config.minScore,
  cooldownDays: config.cooldownDays,
  delayMs: 400,
  notifications: notifier !== null,
  onAlert: (alert) => notifier?.notify(alert),
  onScanned: () => notifier?.publish(store.list()),
});

const app = createApp({
  staticDir: config.staticDir,
  allowedIps: config.allowedIps,
  version: config.version,
  deps: { store, scanner, yahoo },
});

const server = app.listen(config.port, config.host, () => {
  const { port } = server.address() as AddressInfo;
  console.log(
    `Aktienradar v${config.version} läuft auf http://${config.host}:${port} ` +
      `(Daten: ${config.dataDir}, Addon-Modus: ${config.addonMode ? 'ja' : 'nein'}, ` +
      `IP-Filter: ${config.allowedIps?.join(', ') ?? 'aus'})`,
  );
  console.log(
    `Prüfung alle ${config.scanIntervalMinutes} min, Meldung ab Score ${config.minScore}, ` +
      `Home Assistant: ${notifier ? 'verbunden' : 'nicht verfügbar'}.`,
  );
  if (process.env['SCAN_ON_START'] !== '0') scanner.start();
});
server.on('error', (error) => {
  console.error('Server konnte nicht gestartet werden:', error);
  process.exit(1);
});

let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} empfangen, beende …`);
  scanner.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
