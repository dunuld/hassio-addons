import { mkdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db/database.js';
import { HaEventListener, personUserId } from './home-assistant.js';
import { HolidayCalendar } from './holidays.js';
import { StampService } from './services/stamp.service.js';
import { TimeService } from './services/time.service.js';
import { STAMP_EVENT, StampEventHandler } from './stamp-events.js';
import { describeTimeZone, resolveTimeZone } from './timezone.js';

const config = loadConfig();
mkdirSync(config.dataDir, { recursive: true });
const db = openDatabase(config.dbPath);
// Zeitzone aus Home Assistant – „heute“/„jetzt“ hängen so nicht von der Container-Zeitzone ab.
const zone = await resolveTimeZone();
console.log(describeTimeZone(zone));

const app = createApp(db, {
  staticDir: config.staticDir,
  allowedIps: config.allowedIps,
  version: config.version,
  fallbackUser: config.fallbackUser,
  timeZone: zone.timeZone,
});

const server = app.listen(config.port, config.host, () => {
  const { port } = server.address() as AddressInfo;
  console.log(
    `Zeiterfassung v${config.version} läuft auf http://${config.host}:${port} ` +
      `(DB: ${config.dbPath}, Addon-Modus: ${config.addonMode ? 'ja' : 'nein'}, ` +
      `IP-Filter: ${config.allowedIps?.join(', ') ?? 'aus'})`,
  );
});
server.on('error', (error) => {
  console.error('Server konnte nicht gestartet werden:', error);
  process.exit(1);
});

// Stempeln aus Automationen: nur im Add-on, dort stellt der Supervisor das Token bereit.
const token = process.env['SUPERVISOR_TOKEN'];
let events: HaEventListener | undefined;
if (token) {
  const time = new TimeService(db, new HolidayCalendar(), undefined, zone.timeZone);
  const handler = new StampEventHandler(time, new StampService(db, time), {
    userIdOf: (person) => personUserId(person, token),
  });
  events = new HaEventListener({
    token,
    eventType: STAMP_EVENT,
    onEvent: (data) => void handler.handle(data),
  });
  events.start();
}

let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} empfangen, beende …`);
  events?.stop();
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
