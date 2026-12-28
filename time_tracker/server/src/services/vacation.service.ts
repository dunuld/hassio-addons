import type {
  User,
  VacationAccount,
  VacationCarryover,
  VacationCarryoverInput,
  VacationEntitlement,
  VacationEntitlementInput,
} from '../../../shared/api-types.js';
import {
  scheduleFor,
  vacationAccount,
  vacationDayValue,
  weekdayOf,
  yearlyEntitlement,
} from '../../../shared/time-calc.js';
import type { Database } from '../db/database.js';
import type { HolidayCalendar } from '../holidays.js';
import type { TimeService } from './time.service.js';

type Row = Record<string, unknown>;

export function toEntitlement(row: Row): VacationEntitlement {
  return {
    id: Number(row['id']),
    validFrom: String(row['valid_from']),
    daysPerYear: Number(row['days_per_year']),
  };
}

export function toCarryover(row: Row): VacationCarryover {
  return {
    year: Number(row['year']),
    days: Number(row['days']),
    expiresOn: row['expires_on'] === null ? null : String(row['expires_on']),
  };
}

/** Urlaubsanspruch, Übertrag aus dem Vorjahr und das daraus berechnete Urlaubskonto. */
export class VacationService {
  constructor(
    private readonly db: Database,
    private readonly time: TimeService,
    private readonly holidays: HolidayCalendar,
  ) {}

  entitlements(userId: string): VacationEntitlement[] {
    return this.db
      .prepare('SELECT * FROM vacation_entitlement WHERE user_id = ? ORDER BY valid_from')
      .all(userId)
      .map(toEntitlement);
  }

  /** Ein Anspruch pro Stichtag: erneutes Speichern mit gleichem Datum überschreibt ihn. */
  saveEntitlement(userId: string, input: VacationEntitlementInput): void {
    this.db
      .prepare(
        `INSERT INTO vacation_entitlement (user_id, valid_from, days_per_year) VALUES (?, ?, ?)
         ON CONFLICT (user_id, valid_from) DO UPDATE SET days_per_year = excluded.days_per_year`,
      )
      .run(userId, input.validFrom, input.daysPerYear);
  }

  /** `false` = nicht gefunden */
  deleteEntitlement(userId: string, id: number): boolean {
    return (
      Number(
        this.db
          .prepare('DELETE FROM vacation_entitlement WHERE id = ? AND user_id = ?')
          .run(id, userId).changes,
      ) > 0
    );
  }

  carryovers(userId: string): VacationCarryover[] {
    return this.db
      .prepare('SELECT * FROM vacation_carryover WHERE user_id = ? ORDER BY year')
      .all(userId)
      .map(toCarryover);
  }

  saveCarryover(userId: string, year: number, input: VacationCarryoverInput): void {
    this.db
      .prepare(
        `INSERT INTO vacation_carryover (user_id, year, days, expires_on) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, year)
         DO UPDATE SET days = excluded.days, expires_on = excluded.expires_on`,
      )
      .run(userId, year, input.days, input.expiresOn);
  }

  /** `false` = nicht gefunden */
  deleteCarryover(userId: string, year: number): boolean {
    return (
      Number(
        this.db
          .prepare('DELETE FROM vacation_carryover WHERE user_id = ? AND year = ?')
          .run(userId, year).changes,
      ) > 0
    );
  }

  /**
   * Urlaubskonto eines Kalenderjahres zum heutigen Tag. Gezählt werden Tage mit Tagesart Urlaub
   * an Arbeitstagen des jeweils gültigen Arbeitszeitmodells, die kein gesetzlicher Feiertag sind
   * – auch vor „Zeiterfassung ab“ (vor dem ersten Modell gilt das erste Modell).
   * Ist ein Resturlaub zum Start angegeben, beginnt das Konto des Startjahres mit diesem Wert und
   * zählt nur Urlaub ab „Zeiterfassung ab“.
   */
  account(user: User, year: number): VacationAccount {
    const schedules = this.time.schedules(user.id);
    const uses = this.db
      .prepare(
        `SELECT date FROM work_day
          WHERE user_id = ? AND day_type = 'vacation' AND date BETWEEN ? AND ?`,
      )
      .all(user.id, `${year}-01-01`, `${year}-12-31`)
      .map((r) => {
        const date = String(r['date']);
        const schedule = scheduleFor(schedules, date) ?? schedules[0];
        const isWorkday = !!schedule?.workdays.includes(weekdayOf(date));
        const isHoliday = this.holidays.holidayName(user.region, date) !== null;
        return { date, days: vacationDayValue('vacation', isWorkday, isHoliday) };
      })
      .filter((u) => u.days > 0);
    const carryover = this.carryovers(user.id).find((c) => c.year === year) ?? null;
    const opening =
      user.openingVacationDays !== null && Number(user.trackingStart.slice(0, 4)) === year
        ? { from: user.trackingStart, days: user.openingVacationDays }
        : null;
    return vacationAccount({
      year,
      asOf: this.time.today(),
      entitlementDays: yearlyEntitlement(this.entitlements(user.id), year),
      opening,
      carryover,
      uses,
    });
  }
}
