import { Router } from 'express';
import type { BackupImportRequest } from '../../../shared/api-types.js';
import type { BackupService } from '../services/backup.service.js';

/** Maximale Größe einer hochgeladenen Datensicherung (JSON-Body). */
export const MAX_BACKUP_BYTES = 20 * 1024 * 1024;

export function backupRouter(backup: BackupService): Router {
  const router = Router();

  /** Datensicherung als JSON-Datei herunterladen. */
  router.get('/', (_req, res) => {
    const date = new Date().toISOString().slice(0, 10);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="haushaltsbuch-datensicherung-${date}.json"`,
    );
    res.json(backup.export());
  });

  router.post('/import', (req, res) => {
    const body = (req.body ?? {}) as Partial<BackupImportRequest>;
    res.json(backup.import(body.backup, body.mode ?? 'merge'));
  });

  router.get('/status', (_req, res) => {
    res.json(backup.status());
  });

  /** Vorgemerkte (noch nicht anwendbare) Zuordnungen verwerfen. */
  router.delete('/pending', (_req, res) => {
    backup.clearPending();
    res.status(204).end();
  });

  return router;
}
