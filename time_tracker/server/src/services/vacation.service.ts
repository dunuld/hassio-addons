import type {
  IsoDate,
  User,
  VacationAccount,
  VacationCarryover,
  VacationCarryoverInput,
  VacationEntitlement,
  VacationEntitlementInput,
} from '../../../shared/api-types.js';
import {
  halfHolidayName,
  scheduleFor,
  vacationAccount,
  vacationDayValue,
  type VacationUse,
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
   * – auch vor „Zeiterfassung ab“ (vor dem ersten Modell gilt das erste Modell). Halbe Urlaubstage
   * und Urlaub an halben Feiertagen (24.12./31.12., falls eingestellt) zählen 0,5.
   * Ist ein Resturlaub zum Start angegeben, beginnt das Konto des Startjahres mit diesem Wert und
   * zählt nur Urlaub ab „Zeiterfassung ab“.
   *
   * Nicht genommener Urlaub geht ab dem Startjahr automatisch ins Folgejahr über (geplanter gilt
   * als genommen) und verfällt nach `carryoverExpiry`. Jahre vor dem Start sind nicht erfasst und
   * liefern keinen Übertrag. Ein von Hand eingetragener Übertrag hat Vorrang.
   */
  account(user: User, year: number): VacationAccount {
    const startYear = Number(user.trackingStart.slice(0, 4));
    const entitlements = this.entitlements(user.id);
    const manual = new Map(this.carryovers(user.id).map((c) => [c.year, c]));
    const uses = this.uses(user, Math.min(startYear, year), year);
    const accountOf = (y: number, asOf: IsoDate, carryover: VacationCarryoverInput | null) =>
      vacationAccount({
        year: y,
        asOf,
        entitlementDays: yearlyEntitlement(entitlements, y),
        opening:
          user.openingVacationDays !== null && y === startYear
            ? { from: user.trackingStart, days: user.openingVacationDays }
            : null,
        carryover,
        uses: uses.filter((u) => u.date.startsWith(`${y}-`)),
      });

    let carryover: VacationCarryoverInput | null = manual.get(year) ?? null;
    if (!carryover && year > startYear) {
      // Ab dem letzten von Hand eingetragenen Übertrag (sonst ab dem Startjahr) durchrechnen
      let y = year - 1;
      while (y > startYear && !manual.has(y)) y--;
      carryover = manual.get(y) ?? null;
      for (; y < year; y++) {
        const rest = accountOf(y, `${y}-12-31`, carryover).remainingDays;
        carryover = {
          days: Math.max(0, rest),
          expiresOn: user.carryoverExpiry && `${y + 1}-${user.carryoverExpiry}`,
        };
      }
      // Ohne Rest gibt es auch nichts, was verfallen kann.
      if (carryover?.days === 0) carryover = null;
    }
    return accountOf(year, this.time.today(), carryover);
  }

  /** Urlaubstage der Jahre `fromYear` bis `toYear`, die vom Konto abgehen. */
  private uses(user: User, fromYear: number, toYear: number): VacationUse[] {
    const schedules = this.time.schedules(user.id);
    return this.db
      .prepare(
        `SELECT date, half_day FROM work_day
          WHERE user_id = ? AND day_type = 'vacation' AND date BETWEEN ? AND ?`,
      )
      .all(user.id, `${fromYear}-01-01`, `${toYear}-12-31`)
      .map((r) => {
        const date = String(r['date']);
        const schedule = scheduleFor(schedules, date) ?? schedules[0];
        const isWorkday = !!schedule?.workdays.includes(weekdayOf(date));
        const isHoliday = this.holidays.holidayName(user.region, date) !== null;
        return {
          date,
          days: vacationDayValue('vacation', isWorkday, isHoliday, {
            halfDay: Number(r['half_day']) === 1,
            halfHoliday: user.halfHolidays && halfHolidayName(date) !== null,
          }),
        };
      })
      .filter((u) => u.days > 0);
  }
}
