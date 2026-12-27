import { Router } from 'express';
import { MAX_ABSENCE_DAYS, type AbsenceService } from '../services/absence.service.js';
import type { TimeService } from '../services/time.service.js';
import { userOf } from '../user-context.js';
import * as v from '../validate.js';

/** Urlaub, Krankheit oder Gleittage für einen Zeitraum eintragen (unter `/absences`). */
export function absenceRouter(absence: AbsenceService, time: TimeService): Router {
  const router = Router();

  // Vorschau: belegte Arbeitstage und Tage mit Stempeln/Buchungen – ändert nichts
  router.post('/preview', (req, res) => {
    const user = userOf(res, time);
    res.json(absence.preview(user, v.absence(req.body ?? {}, MAX_ABSENCE_DAYS)));
  });

  router.post('/', (req, res) => {
    const user = userOf(res, time);
    res.json(absence.apply(user, v.absence(req.body ?? {}, MAX_ABSENCE_DAYS)));
  });

  return router;
}
