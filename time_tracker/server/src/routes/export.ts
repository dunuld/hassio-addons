import { Router, type Request, type Response } from 'express';
import type { IsoDate } from '../../../shared/api-types.js';
import { daysBetween } from '../../../shared/time-calc.js';
import { badRequest } from '../http-error.js';
import type { ExportService } from '../services/export.service.js';
import type { TimeService } from '../services/time.service.js';
import { userOf } from '../user-context.js';
import * as v from '../validate.js';
import { MAX_SUMMARY_DAYS } from './days.js';
import { MAX_REPORT_DAYS } from './report.js';

function period(req: Request, maxDays: number): { from: IsoDate; to: IsoDate } {
  const from = v.date(req.query['from'], 'from');
  const to = v.date(req.query['to'], 'to');
  if (to < from) throw badRequest('to muss nach from liegen');
  if (daysBetween(from, to) >= maxDays) throw badRequest('Zeitraum zu lang');
  return { from, to };
}

function month(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value))
    throw badRequest('month ungültig (erwartet JJJJ-MM)');
  return value;
}

function sendCsv(res: Response, filename: string, csv: string): void {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csv);
}

/** Monatsbericht, CSV-Exporte und Home-Office-Liste – nur Daten des angemeldeten Benutzers. */
export function exportRouter(exports: ExportService, time: TimeService): Router {
  const router = Router();

  router.get('/export/month', (req, res) => {
    const user = userOf(res, time);
    res.json(exports.monthReport(user, month(req.query['month'])));
  });

  router.get('/export/days.csv', (req, res) => {
    const user = userOf(res, time);
    const { from, to } = period(req, MAX_SUMMARY_DAYS);
    sendCsv(res, `zeiterfassung-tage-${from}-${to}.csv`, exports.daysCsv(user, from, to));
  });

  router.get('/export/bookings.csv', (req, res) => {
    const user = userOf(res, time);
    const { from, to } = period(req, MAX_REPORT_DAYS);
    sendCsv(res, `zeiterfassung-buchungen-${from}-${to}.csv`, exports.bookingsCsv(user, from, to));
  });

  router.get('/export/home-office', (req, res) => {
    const user = userOf(res, time);
    res.json(exports.homeOffice(user, v.year(req.query['year'])));
  });

  router.get('/export/home-office.csv', (req, res) => {
    const user = userOf(res, time);
    const year = v.year(req.query['year']);
    sendCsv(res, `zeiterfassung-home-office-${year}.csv`, exports.homeOfficeCsv(user, year));
  });

  return router;
}
