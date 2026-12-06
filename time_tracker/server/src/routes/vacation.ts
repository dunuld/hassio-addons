import { Router } from 'express';
import { notFound, parseId } from '../http-error.js';
import type { TimeService } from '../services/time.service.js';
import type { VacationService } from '../services/vacation.service.js';
import { userOf } from '../user-context.js';
import * as v from '../validate.js';

/** Urlaubskonto, Jahresurlaub („gültig ab“) und Übertrag aus dem Vorjahr (unter `/me/vacation`). */
export function vacationRouter(vacation: VacationService, time: TimeService): Router {
  const router = Router();

  // Urlaubskonto eines Jahres; Standard: aktuelles Jahr
  router.get('/', (req, res) => {
    const user = userOf(res, time);
    const year =
      req.query['year'] === undefined
        ? Number(time.today().slice(0, 4))
        : v.year(req.query['year']);
    res.json(vacation.account(user, year));
  });

  router.get('/entitlements', (_req, res) => {
    res.json(vacation.entitlements(userOf(res, time).id));
  });

  router.post('/entitlements', (req, res) => {
    const user = userOf(res, time);
    vacation.saveEntitlement(user.id, v.vacationEntitlement(req.body ?? {}));
    res.status(201).json(vacation.entitlements(user.id));
  });

  router.delete('/entitlements/:id', (req, res) => {
    const user = userOf(res, time);
    if (!vacation.deleteEntitlement(user.id, parseId(req.params['id'])))
      throw notFound('Urlaubsanspruch nicht gefunden');
    res.status(204).end();
  });

  router.get('/carryovers', (_req, res) => {
    res.json(vacation.carryovers(userOf(res, time).id));
  });

  router.put('/carryovers/:year', (req, res) => {
    const user = userOf(res, time);
    const year = v.year(req.params['year']);
    vacation.saveCarryover(user.id, year, v.vacationCarryover(req.body ?? {}, year));
    res.json(vacation.carryovers(user.id));
  });

  router.delete('/carryovers/:year', (req, res) => {
    const user = userOf(res, time);
    if (!vacation.deleteCarryover(user.id, v.year(req.params['year'])))
      throw notFound('Übertrag nicht gefunden');
    res.status(204).end();
  });

  return router;
}
