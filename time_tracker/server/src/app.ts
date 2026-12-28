import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express, { type ErrorRequestHandler, type Express, type RequestHandler } from 'express';
import type { ApiError, HealthResponse } from '../../shared/api-types.js';
import type { Database } from './db/database.js';
import { HolidayCalendar } from './holidays.js';
import { HttpError } from './http-error.js';
import { absenceRouter } from './routes/absence.js';
import { backupRouter } from './routes/backup.js';
import { daysRouter } from './routes/days.js';
import { exportRouter } from './routes/export.js';
import { meRouter } from './routes/me.js';
import { projectsRouter } from './routes/projects.js';
import { reportRouter } from './routes/report.js';
import { vacationRouter } from './routes/vacation.js';
import { AbsenceService } from './services/absence.service.js';
import { BackupService } from './services/backup.service.js';
import { ExportService } from './services/export.service.js';
import { ReportService } from './services/report.service.js';
import { TimeService } from './services/time.service.js';
import { VacationService } from './services/vacation.service.js';
import { identifyUser, type HaUser } from './user-context.js';

export interface AppOptions {
  /** Verzeichnis des Angular-Builds; fehlt es, wird nur die API bereitgestellt. */
  staticDir?: string;
  /** Erlaubte Client-IPs; `null`/leer = kein Filter. */
  allowedIps?: string[] | null;
  version?: string;
  /** Benutzer, wenn kein Ingress-Header gesetzt ist (nur lokale Entwicklung); sonst 401. */
  fallbackUser?: HaUser | null;
  /** Uhr für „heute“/„jetzt“ (Tests) */
  now?: () => Date;
  /** IANA-Zeitzone für „heute“/„jetzt“; Standard: Zeitzone der Node-Laufzeit */
  timeZone?: string;
}

/** Entfernt das IPv4-mapped-Präfix (`::ffff:172.30.32.2` → `172.30.32.2`). */
export function normalizeIp(ip: string | undefined): string {
  if (!ip) return '';
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}

/**
 * Health-Check (Status und Version). Der Watchdog des Supervisors (`watchdog` in config.yaml)
 * fragt ihn direkt über das interne Netz ab, nicht über den Ingress-Proxy – deshalb ist er vom
 * IP-Filter ausgenommen.
 */
export const HEALTH_PATH = '/api/health';

/**
 * Lässt nur Anfragen von erlaubten IPs zu (z. B. HA-Ingress-Proxy).
 * Bewertet wird die Socket-Adresse – X-Forwarded-For wird bewusst ignoriert.
 * `publicPaths` sind für GET/HEAD von jeder Adresse erreichbar (exakter Pfad, z. B. HEALTH_PATH).
 */
export function ipFilter(allowedIps: string[], publicPaths: string[] = []): RequestHandler {
  const allowed = new Set(allowedIps.map(normalizeIp));
  const open = new Set(publicPaths);
  return (req, res, next) => {
    if (allowed.has(normalizeIp(req.socket.remoteAddress))) return next();
    if ((req.method === 'GET' || req.method === 'HEAD') && open.has(req.path)) return next();
    res.status(403).type('text/plain').send('Forbidden: Zugriff nur über Home Assistant Ingress');
  };
}

/** Wandelt Fehler in JSON-Antworten um; Details interner Fehler landen nur im Log. */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json(err.toBody());
    return;
  }
  const status = typeof err?.status === 'number' ? err.status : 500;
  if (status >= 500) console.error(err);
  const body: ApiError = {
    error: status >= 500 ? 'Interner Serverfehler' : String(err?.message ?? 'Fehlerhafte Anfrage'),
  };
  res.status(status).json(body);
};

export function createApp(db: Database, options: AppOptions = {}): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);

  if (options.allowedIps?.length) app.use(ipFilter(options.allowedIps, [HEALTH_PATH]));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  const api = express.Router();
  // Datensicherungen können mehrere Jahre umfassen – nur der Import erhält ein höheres Limit.
  const json = express.json({ limit: '1mb' });
  const importJson = express.json({ limit: '20mb' });
  api.use((req, res, next) => (req.path === '/me/import' ? importJson : json)(req, res, next));
  api.get('/health', (_req, res) => {
    const body: HealthResponse = { status: 'ok', version: options.version ?? '0.0.0' };
    res.json(body);
  });

  const holidays = new HolidayCalendar();
  const time = new TimeService(db, holidays, options.now, options.timeZone);

  api.get('/regions', (_req, res) => {
    res.json(holidays.regions());
  });
  api.use(identifyUser(options.fallbackUser ?? null));
  const vacation = new VacationService(db, time, holidays);
  const backup = new BackupService(db, time, vacation, holidays, options.version ?? '0.0.0');
  api.use('/me', backupRouter(backup, time));
  api.use('/me/vacation', vacationRouter(vacation, time));
  api.use('/me', meRouter(db, time, vacation, holidays));
  api.use('/absences', absenceRouter(new AbsenceService(db, time, holidays), time));
  api.use(daysRouter(db, time));
  api.use(projectsRouter(db, time));
  const report = new ReportService(db, time);
  api.use(reportRouter(report, time));
  api.use(exportRouter(new ExportService(db, time, report), time));

  api.use((_req, res) => {
    const body: ApiError = { error: 'Nicht gefunden', code: 'NOT_FOUND' };
    res.status(404).json(body);
  });
  app.use('/api', api);

  const staticDir = options.staticDir;
  const indexFile = staticDir ? join(staticDir, 'index.html') : undefined;
  if (staticDir && indexFile && existsSync(indexFile)) {
    app.use(
      express.static(staticDir, {
        index: false,
        setHeaders: (res, filePath) => {
          // Gehashte Bundles dauerhaft cachen, index.html nie (neue Versionen nach Update).
          if (/-[A-Z0-9]{8,}\.(js|css)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    // Hash-Routing: alle übrigen GET-Anfragen liefern die App-Shell.
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexFile);
    });
  }

  app.use(errorHandler);

  return app;
}
