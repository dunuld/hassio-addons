import { Router } from 'express';
import type { BackupService } from '../services/backup.service.js';
import type { TimeService } from '../services/time.service.js';
import { haUserOf, userOf } from '../user-context.js';

/** Datensicherung des eigenen Benutzers als JSON (unter `/me`). */
export function backupRouter(backup: BackupService, time: TimeService): Router {
  const router = Router();

  router.get('/export', (_req, res) => {
    const user = userOf(res, time);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="zeiterfassung-${time.today()}.json"`,
    );
    res.json(backup.export(user.id));
  });

  // Ersetzt alle Daten des Benutzers; funktioniert auch vor der Einrichtung (Wiederherstellung).
  router.post('/import', (req, res) => {
    res.json(backup.import(haUserOf(res), req.body));
  });

  return router;
}
