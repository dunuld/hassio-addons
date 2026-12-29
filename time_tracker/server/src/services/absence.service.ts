import type {
  AbsenceConflict,
  AbsenceInput,
  AbsencePreview,
  IsoDate,
  TimeStamp,
  User,
} from '../../../shared/api-types.js';
import { baseTargetMinutes, dateRange, scheduleFor, weekdayOf } from '../../../shared/time-calc.js';
import { transaction, type Database } from '../db/database.js';
import { conflict } from '../http-error.js';
import type { HolidayCalendar } from '../holidays.js';
import { toStamp, type TimeService } from './time.service.js';

/** Längster Zeitraum einer Abwesenheit (ein Jahr). */
export const MAX_ABSENCE_DAYS = 366;

/**
 * Trägt eine Tagesart (Urlaub, Krank, Gleittag – Urlaub und Gleittag auch als halbe Tage) für
 * einen Zeitraum ein. Belegt werden nur Arbeitstage laut Arbeitszeitmodell ab „Zeiterfassung ab“ –
 * Wochenenden, arbeitsfreie Tage und gesetzliche Feiertage bleiben unverändert.
 */
export class AbsenceService {
  constructor(
    private readonly db: Database,
    private readonly time: TimeService,
    private readonly holidays: HolidayCalendar,
  ) {}

  /** Welche Tage die Abwesenheit belegen würde und welche davon schon Stempel/Buchungen haben. */
  preview(user: User, input: AbsenceInput): AbsencePreview {
    const { from, to, dayType } = input;
    const halfDay = input.halfDay ?? false;
    const schedules = this.time.schedules(user.id);
    const days = dateRange(from, to).filter((date) => {
      if (date < user.trackingStart || this.holidays.holidayName(user.region, date)) return false;
      const schedule = scheduleFor(schedules, date);
      return schedule !== null && baseTargetMinutes(schedule, weekdayOf(date)) > 0;
    });

    const stamps = new Map<IsoDate, TimeStamp[]>();
    for (const r of this.db
      .prepare(
        'SELECT * FROM time_stamp WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY start_time',
      )
      .all(user.id, from, to)) {
      const date = String(r['date']);
      stamps.set(date, [...(stamps.get(date) ?? []), toStamp(r)]);
    }
    const booked = new Map(
      this.db
        .prepare(
          `SELECT date, SUM(quarters) AS q FROM booking
            WHERE user_id = ? AND date BETWEEN ? AND ? GROUP BY date`,
        )
        .all(user.id, from, to)
        .map((r) => [String(r['date']), Number(r['q'])]),
    );
    // Halbe Tage behalten Stempel und Buchungen (die andere Hälfte wird gearbeitet).
    const conflicts = days
      .filter(() => !halfDay)
      .map((date): AbsenceConflict => ({
        date,
        stamps: stamps.get(date) ?? [],
        bookedQuarters: booked.get(date) ?? 0,
      }))
      .filter((c) => c.stamps.length > 0 || c.bookedQuarters > 0);
    return { from, to, dayType, halfDay, days, conflicts };
  }

  /**
   * Setzt die Tagesart an allen belegten Tagen (Ort und Notiz bleiben erhalten). Tage mit Stempeln
   * oder Buchungen werden nur mit `overwrite` eingetragen; deren Stempel und Buchungen werden
   * dabei gelöscht.
   */
  apply(user: User, input: AbsenceInput): AbsencePreview {
    return transaction(this.db, () => {
      const preview = this.preview(user, input);
      if (preview.conflicts.length && !input.overwrite) {
        const n = preview.conflicts.length;
        throw conflict(
          `${n === 1 ? 'Ein Tag hat' : `${n} Tage haben`} bereits Stempel oder Buchungen – bitte das Überschreiben bestätigen`,
          'ABSENCE_CONFLICT',
        );
      }
      const setType = this.db.prepare(
        `INSERT INTO work_day (user_id, date, day_type, half_day) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, date)
         DO UPDATE SET day_type = excluded.day_type, half_day = excluded.half_day`,
      );
      for (const date of preview.days)
        setType.run(user.id, date, input.dayType, preview.halfDay ? 1 : 0);
      const deleteStamps = this.db.prepare('DELETE FROM time_stamp WHERE user_id = ? AND date = ?');
      const deleteBookings = this.db.prepare('DELETE FROM booking WHERE user_id = ? AND date = ?');
      for (const { date } of preview.conflicts) {
        deleteStamps.run(user.id, date);
        deleteBookings.run(user.id, date);
      }
      return preview;
    });
  }
}
