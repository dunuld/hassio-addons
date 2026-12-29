import { Router } from 'express';
import type { MeResponse, SetupInput, UserSettings } from '../../../shared/api-types.js';
import { transaction, type Database } from '../db/database.js';
import type { HolidayCalendar } from '../holidays.js';
import { conflict, notFound, parseId } from '../http-error.js';
import type { TimeService } from '../services/time.service.js';
import type { VacationService } from '../services/vacation.service.js';
import { haUserOf, userOf } from '../user-context.js';
import * as v from '../validate.js';

/** Eigener Benutzer: Einrichtung, Einstellungen, Arbeitszeitmodelle, Saldo. */
export function meRouter(
  db: Database,
  time: TimeService,
  vacation: VacationService,
  holidays: HolidayCalendar,
): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    const ha = haUserOf(res);
    const body: MeResponse = {
      user: time.findUser(ha.id),
      haDisplayName: ha.displayName,
      today: time.today(),
    };
    res.json(body);
  });

  router.post('/', (req, res) => {
    const ha = haUserOf(res);
    if (time.findUser(ha.id)) throw conflict('Benutzer ist bereits eingerichtet');
    const input = (req.body ?? {}) as Partial<SetupInput>;
    const s = v.settings(input, holidays, false) as UserSettings;
    const sched = v.schedule({ ...input, validFrom: s.trackingStart });
    const vacationDaysPerYear = v.optionalVacationDays(input.vacationDaysPerYear, 'Jahresurlaub');
    transaction(db, () => {
      db.prepare(
        `INSERT INTO app_user (id, display_name, region, tracking_start, opening_balance_min,
                               opening_vacation_days, carryover_expiry, auto_break, default_location,
                               half_holidays)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        ha.id,
        ha.displayName,
        s.region,
        s.trackingStart,
        s.openingBalanceMinutes,
        s.openingVacationDays,
        s.carryoverExpiry,
        s.autoBreak ? 1 : 0,
        s.defaultLocation,
        s.halfHolidays ? 1 : 0,
      );
      db.prepare(
        'INSERT INTO work_schedule (user_id, valid_from, weekly_minutes, workdays) VALUES (?, ?, ?, ?)',
      ).run(ha.id, sched.validFrom, sched.weeklyMinutes, sched.workdays.join(','));
      if (vacationDaysPerYear !== null)
        vacation.saveEntitlement(ha.id, {
          validFrom: `${s.trackingStart.slice(0, 4)}-01-01`,
          daysPerYear: vacationDaysPerYear,
        });
    });
    res.status(201).json(time.findUser(ha.id));
  });

  router.patch('/', (req, res) => {
    const user = userOf(res, time);
    const s = { ...user, ...v.settings(req.body ?? {}, holidays, true) };
    db.prepare(
      `UPDATE app_user SET display_name = ?, region = ?, tracking_start = ?, opening_balance_min = ?,
              opening_vacation_days = ?, carryover_expiry = ?, auto_break = ?, default_location = ?,
              half_holidays = ? WHERE id = ?`,
    ).run(
      haUserOf(res).displayName,
      s.region,
      s.trackingStart,
      s.openingBalanceMinutes,
      s.openingVacationDays,
      s.carryoverExpiry,
      s.autoBreak ? 1 : 0,
      s.defaultLocation,
      s.halfHolidays ? 1 : 0,
      user.id,
    );
    res.json(time.findUser(user.id));
  });

  router.get('/balance', (req, res) => {
    const user = userOf(res, time);
    const asOf = req.query['asOf'] === undefined ? undefined : v.date(req.query['asOf'], 'asOf');
    res.json(time.balance(user, asOf));
  });

  router.get('/schedules', (_req, res) => {
    res.json(time.schedules(userOf(res, time).id));
  });

  // Ein Modell pro Stichtag: erneutes Speichern mit gleichem Datum überschreibt es.
  router.post('/schedules', (req, res) => {
    const user = userOf(res, time);
    const s = v.schedule(req.body ?? {});
    db.prepare(
      `INSERT INTO work_schedule (user_id, valid_from, weekly_minutes, workdays) VALUES (?, ?, ?, ?)
       ON CONFLICT (user_id, valid_from)
       DO UPDATE SET weekly_minutes = excluded.weekly_minutes, workdays = excluded.workdays`,
    ).run(user.id, s.validFrom, s.weeklyMinutes, s.workdays.join(','));
    res.status(201).json(time.schedules(user.id));
  });

  router.delete('/schedules/:id', (req, res) => {
    const user = userOf(res, time);
    const id = parseId(req.params['id']);
    const all = time.schedules(user.id);
    if (!all.some((s) => s.id === id)) throw notFound('Arbeitszeitmodell nicht gefunden');
    if (all.length === 1) throw conflict('Das letzte Arbeitszeitmodell kann nicht gelöscht werden');
    db.prepare('DELETE FROM work_schedule WHERE id = ? AND user_id = ?').run(id, user.id);
    res.status(204).end();
  });

  return router;
}
