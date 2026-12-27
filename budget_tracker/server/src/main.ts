import { mkdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db/database.js';
import { HomeAssistantClient, HomeAssistantSync } from './home-assistant.js';

const config = loadConfig();
mkdirSync(config.uploadsDir, { recursive: true });
const db = openDatabase(config.dbPath);

// ---- Home Assistant: Sensoren veröffentlichen ----
let onChange: (() => void) | undefined;
if (config.publishSensors && config.supervisorToken) {
  const sync = new HomeAssistantSync(db, new HomeAssistantClient(config.supervisorToken));
  let pending: NodeJS.Timeout | null = null;
  onChange = () => {
    // Mehrere Änderungen (z. B. mehrere Uploads) zu einer Aktualisierung bündeln
    pending ??= setTimeout(() => {
      pending = null;
      void sync.publish();
    }, 2000);
  };
  void sync.publish();
}

const app = createApp(db, {
  staticDir: config.staticDir,
  allowedIps: config.allowedIps,
  version: config.version,
  uploadsDir: config.uploadsDir,
  onChange,
});

const server = app.listen(config.port, config.host, () => {
  const { port } = server.address() as AddressInfo;
  console.log(
    `Haushaltsbuch v${config.version} läuft auf http://${config.host}:${port} ` +
      `(DB: ${config.dbPath}, Addon-Modus: ${config.addonMode ? 'ja' : 'nein'}, ` +
      `IP-Filter: ${config.allowedIps?.join(', ') ?? 'aus'}, ` +
      `HA-Sensoren: ${config.publishSensors ? 'an' : 'aus'})`,
  );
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
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
