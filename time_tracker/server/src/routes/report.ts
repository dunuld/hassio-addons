import { Router, type Request } from 'express';
import type { IsoDate } from '../../../shared/api-types.js';
import { daysBetween } from '../../../shared/time-calc.js';
import { badRequest, parseId } from '../http-error.js';
import type { ReportService } from '../services/report.service.js';
import type { TimeService } from '../services/time.service.js';
import { userOf } from '../user-context.js';
import * as v from '../validate.js';

/** Längster auswertbarer Zeitraum (gut zehn Jahre). */
export const MAX_REPORT_DAYS = 3700;

function period(req: Request): { from: IsoDate; to: IsoDate } {
  const from = v.date(req.query['from'], 'from');
  const to = v.date(req.query['to'], 'to');
  if (to < from) throw badRequest('to muss nach from liegen');
  if (daysBetween(from, to) >= MAX_REPORT_DAYS) throw badRequest('Zeitraum zu lang');
  return { from, to };
}

const optionalId = (value: unknown): number | undefined =>
  value === undefined ? undefined : parseId(value);

/** Auswertung je Projekt und Arbeitspaket – nur Daten des angemeldeten Benutzers. */
export function reportRouter(report: ReportService, time: TimeService): Router {
  const router = Router();

  router.get('/report', (req, res) => {
    const user = userOf(res, time);
    const { from, to } = period(req);
    res.json(report.report(user, from, to));
  });

  router.get('/report/bookings', (req, res) => {
    const user = userOf(res, time);
    const { from, to } = period(req);
    res.json(
      report.bookings(user, from, to, {
        projectId: optionalId(req.query['projectId']),
        packageId: optionalId(req.query['packageId']),
      }),
    );
  });

  return router;
}
