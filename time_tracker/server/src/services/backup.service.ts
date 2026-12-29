import {
  EXPORT_FORMAT,
  EXPORT_FORMAT_VERSION,
  type ExportBooking,
  type ExportDay,
  type ExportProject,
  type ExportStamp,
  type ImportResult,
  type ScheduleInput,
  type UserExport,
  type UserSettings,
  type VacationCarryover,
  type VacationEntitlementInput,
} from '../../../shared/api-types.js';
import { clockToMinutes, DAY_MINUTES } from '../../../shared/time-calc.js';
import { SCHEMA_VERSION, transaction, type Database } from '../db/database.js';
import type { HolidayCalendar } from '../holidays.js';
import { badRequest, HttpError } from '../http-error.js';
import type { HaUser } from '../user-context.js';
import * as v from '../validate.js';
import type { TimeService } from './time.service.js';
import type { VacationService } from './vacation.service.js';

const str = (value: unknown): string | null => (value === null ? null : String(value));
const MAX_QUARTERS_PER_BOOKING = 24 * 4;

/** Ergänzt Validierungsfehler um die Stelle in der Datei, z. B. „Stempel 3: …“. */
function at<T>(where: string, fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof HttpError)
      throw badRequest(`${where}: ${error.message}`, 'INVALID_IMPORT');
    throw error;
  }
}

function list(value: unknown, name: string): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw badRequest(`${name} fehlt in der Datei`, 'INVALID_IMPORT');
  return value.map((item: unknown) =>
    item && typeof item === 'object' ? (item as Record<string, unknown>) : {},
  );
}

/** Geprüfter Inhalt einer Exportdatei (Arbeitspaket-IDs noch dateiintern). */
interface ImportData {
  settings: UserSettings;
  schedules: ScheduleInput[];
  days: ExportDay[];
  stamps: ExportStamp[];
  projects: ExportProject[];
  bookings: ExportBooking[];
  vacationEntitlements: VacationEntitlementInput[];
  vacationCarryovers: VacationCarryover[];
}

/** JSON-Export und -Import aller Daten eines Benutzers. */
export class BackupService {
  constructor(
    private readonly db: Database,
    private readonly time: TimeService,
    private readonly vacation: VacationService,
    private readonly holidays: HolidayCalendar,
    private readonly appVersion: string,
  ) {}

  export(userId: string): UserExport {
    const user = this.time.findUser(userId);
    if (!user)
      throw new HttpError(409, 'Bitte zuerst die Einrichtung abschließen', 'SETUP_REQUIRED');
    const all = (sql: string) => this.db.prepare(sql).all(userId);

    const packages = all(
      `SELECT wp.* FROM work_package wp JOIN project p ON p.id = wp.project_id
        WHERE p.user_id = ? ORDER BY wp.id`,
    );
    const projects = all('SELECT * FROM project WHERE user_id = ? ORDER BY id').map(
      (p): ExportProject => ({
        code: str(p['code']),
        name: String(p['name']),
        active: Number(p['active']) === 1,
        packages: packages
          .filter((wp) => wp['project_id'] === p['id'])
          .map((wp) => ({
            id: Number(wp['id']),
            code: str(wp['code']),
            name: String(wp['name']),
            active: Number(wp['active']) === 1,
            budgetQuarters: wp['budget_quarters'] === null ? null : Number(wp['budget_quarters']),
          })),
      }),
    );

    return {
      format: EXPORT_FORMAT,
      formatVersion: EXPORT_FORMAT_VERSION,
      schemaVersion: SCHEMA_VERSION,
      appVersion: this.appVersion,
      exportedAt: new Date().toISOString(),
      settings: {
        region: user.region,
        trackingStart: user.trackingStart,
        openingBalanceMinutes: user.openingBalanceMinutes,
        openingVacationDays: user.openingVacationDays,
        carryoverExpiry: user.carryoverExpiry,
        autoBreak: user.autoBreak,
        defaultLocation: user.defaultLocation,
        halfHolidays: user.halfHolidays,
      },
      schedules: this.time
        .schedules(userId)
        .map(({ validFrom, weeklyMinutes, workdays }) => ({ validFrom, weeklyMinutes, workdays })),
      days: all('SELECT * FROM work_day WHERE user_id = ? ORDER BY date').map((d): ExportDay => ({
        date: String(d['date']),
        dayType: str(d['day_type']) as ExportDay['dayType'],
        halfDay: Number(d['half_day']) === 1,
        location: str(d['location']) as ExportDay['location'],
        note: str(d['note']),
      })),
      stamps: all('SELECT * FROM time_stamp WHERE user_id = ? ORDER BY date, start_time').map(
        (s): ExportStamp => ({
          date: String(s['date']),
          start: String(s['start_time']),
          end: str(s['end_time']),
        }),
      ),
      projects,
      bookings: all('SELECT * FROM booking WHERE user_id = ? ORDER BY date, id').map(
        (b): ExportBooking => ({
          date: String(b['date']),
          workPackageId: Number(b['work_package_id']),
          quarters: Number(b['quarters']),
          comment: str(b['comment']),
        }),
      ),
      vacationEntitlements: this.vacation
        .entitlements(userId)
        .map(({ validFrom, daysPerYear }) => ({ validFrom, daysPerYear })),
      vacationCarryovers: this.vacation.carryovers(userId),
    };
  }

  /** Prüft eine Exportdatei vollständig, bevor etwas geändert wird. */
  private parse(input: unknown): ImportData {
    const data = (input && typeof input === 'object' ? input : {}) as Partial<UserExport>;
    if (data.format !== EXPORT_FORMAT)
      throw badRequest('Keine Datensicherung der Zeiterfassung', 'INVALID_IMPORT');
    if (typeof data.formatVersion !== 'number' || data.formatVersion > EXPORT_FORMAT_VERSION)
      throw badRequest(
        'Die Datensicherung stammt aus einer neueren Version des Add-ons – bitte zuerst aktualisieren',
        'INVALID_IMPORT',
      );
    const formatVersion = data.formatVersion;

    const settings = at(
      'Einstellungen',
      () => v.settings(data.settings ?? {}, this.holidays, false) as UserSettings,
    );
    const schedules = list(data.schedules, 'Arbeitszeitmodelle').map((s, i) =>
      at(`Arbeitszeitmodell ${i + 1}`, () => v.schedule(s)),
    );
    if (!schedules.length)
      throw badRequest('Mindestens ein Arbeitszeitmodell ist erforderlich', 'INVALID_IMPORT');

    const days = list(data.days, 'Tage').map((d, i) =>
      at(`Tag ${i + 1}`, (): ExportDay => {
        const date = v.date(d['date']);
        const dayType = d['dayType'] === null ? null : v.dayType(d['dayType']);
        return {
          date,
          dayType,
          // Fehlt in Dateien vor Format 4 (= ganzer Tag)
          halfDay: v.halfDay(d['halfDay'], dayType),
          location: d['location'] === null ? null : v.location(d['location']),
          note: v.optionalText(d['note'], 'Notiz', 500),
        };
      }),
    );

    const stamps = list(data.stamps, 'Stempel').map((s, i) =>
      at(`Stempel ${i + 1}`, (): ExportStamp => {
        const stamp = {
          date: v.date(s['date']),
          start: v.clock(s['start'], 'Kommen'),
          // Enden nach Mitternacht als 24:00–47:59 (wie beim Erfassen, siehe routes/days.ts)
          end: s['end'] === null ? null : v.stampEnd(s['end'], 'Gehen'),
        };
        if (stamp.end !== null) {
          const minutes = clockToMinutes(stamp.end) - clockToMinutes(stamp.start);
          if (minutes <= 0) throw badRequest('Gehen muss nach Kommen liegen');
          if (minutes >= DAY_MINUTES)
            throw badRequest('Gehen muss weniger als 24 Stunden nach Kommen liegen');
        }
        return stamp;
      }),
    );

    const packageIds = new Set<number>();
    const projects = list(data.projects, 'Projekte').map((p, i) =>
      at(`Projekt ${i + 1}`, (): ExportProject => ({
        code: v.optionalText(p['code'], 'Code', 40),
        name: v.text(p['name'], 'Name', 120),
        active: v.bool(p['active'], 'active'),
        packages: list(p['packages'], 'Arbeitspakete').map((wp, j) =>
          at(`Arbeitspaket ${j + 1}`, () => {
            const id = v.int(wp['id'], 'ID', 1, Number.MAX_SAFE_INTEGER);
            if (packageIds.has(id)) throw badRequest(`ID ${id} ist doppelt`);
            packageIds.add(id);
            return {
              id,
              code: v.optionalText(wp['code'], 'Code', 40),
              name: v.text(wp['name'], 'Name', 120),
              active: v.bool(wp['active'], 'active'),
              budgetQuarters:
                wp['budgetQuarters'] === null
                  ? null
                  : v.int(wp['budgetQuarters'], 'Budget (Viertelstunden)', 1, 400_000),
            };
          }),
        ),
      })),
    );

    const bookings = list(data.bookings, 'Buchungen').map((b, i) =>
      at(`Buchung ${i + 1}`, (): ExportBooking => {
        const workPackageId = v.int(b['workPackageId'], 'Arbeitspaket', 1, Number.MAX_SAFE_INTEGER);
        if (!packageIds.has(workPackageId)) throw badRequest('Unbekanntes Arbeitspaket');
        return {
          date: v.date(b['date']),
          workPackageId,
          quarters: v.int(b['quarters'], 'Viertelstunden', 1, MAX_QUARTERS_PER_BOOKING),
          comment: v.optionalText(b['comment'], 'Kommentar', 500),
        };
      }),
    );

    // Format 1 kannte noch kein Urlaubskonto.
    const optionalList = (value: unknown, name: string) =>
      value === undefined && formatVersion < 2 ? [] : list(value, name);
    const vacationEntitlements = optionalList(data.vacationEntitlements, 'Urlaubsansprüche').map(
      (e, i) => at(`Urlaubsanspruch ${i + 1}`, () => v.vacationEntitlement(e)),
    );
    const vacationCarryovers = optionalList(data.vacationCarryovers, 'Urlaubsüberträge').map(
      (c, i) =>
        at(`Urlaubsübertrag ${i + 1}`, (): VacationCarryover => {
          const year = v.year(c['year']);
          return { year, ...v.vacationCarryover(c, year) };
        }),
    );

    return {
      settings,
      schedules,
      days,
      stamps,
      projects,
      bookings,
      vacationEntitlements,
      vacationCarryovers,
    };
  }

  /**
   * Ersetzt alle Daten des Benutzers durch den Inhalt der Exportdatei (in einer Transaktion).
   * Ist der Benutzer noch nicht eingerichtet, wird er dabei angelegt.
   */
  import(ha: HaUser, input: unknown): ImportResult {
    const data = this.parse(input);
    const db = this.db;
    const s = data.settings;
    try {
      transaction(db, () => {
        db.prepare(
          `INSERT INTO app_user (id, display_name, region, tracking_start, opening_balance_min,
                                 opening_vacation_days, carryover_expiry, auto_break, default_location,
                                 half_holidays)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET display_name = excluded.display_name,
             region = excluded.region, tracking_start = excluded.tracking_start,
             opening_balance_min = excluded.opening_balance_min,
             opening_vacation_days = excluded.opening_vacation_days,
             carryover_expiry = excluded.carryover_expiry,
             auto_break = excluded.auto_break, default_location = excluded.default_location,
             half_holidays = excluded.half_holidays`,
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
        for (const sql of [
          'DELETE FROM booking WHERE user_id = ?',
          'DELETE FROM time_stamp WHERE user_id = ?',
          'DELETE FROM work_day WHERE user_id = ?',
          'DELETE FROM work_package WHERE project_id IN (SELECT id FROM project WHERE user_id = ?)',
          'DELETE FROM project WHERE user_id = ?',
          'DELETE FROM work_schedule WHERE user_id = ?',
          'DELETE FROM vacation_entitlement WHERE user_id = ?',
          'DELETE FROM vacation_carryover WHERE user_id = ?',
        ])
          db.prepare(sql).run(ha.id);

        const insertSchedule = db.prepare(
          'INSERT INTO work_schedule (user_id, valid_from, weekly_minutes, workdays) VALUES (?, ?, ?, ?)',
        );
        for (const sc of data.schedules)
          insertSchedule.run(ha.id, sc.validFrom, sc.weeklyMinutes, sc.workdays.join(','));

        const insertDay = db.prepare(
          `INSERT INTO work_day (user_id, date, day_type, half_day, location, note)
           VALUES (?, ?, ?, ?, ?, ?)`,
        );
        for (const d of data.days)
          insertDay.run(ha.id, d.date, d.dayType, d.halfDay ? 1 : 0, d.location, d.note);

        const insertStamp = db.prepare(
          'INSERT INTO time_stamp (user_id, date, start_time, end_time) VALUES (?, ?, ?, ?)',
        );
        for (const st of data.stamps) insertStamp.run(ha.id, st.date, st.start, st.end);

        const insertProject = db.prepare(
          'INSERT INTO project (user_id, code, name, active) VALUES (?, ?, ?, ?)',
        );
        const insertPackage = db.prepare(
          `INSERT INTO work_package (project_id, code, name, active, budget_quarters)
           VALUES (?, ?, ?, ?, ?)`,
        );
        const packageIds = new Map<number, number>();
        for (const p of data.projects) {
          const projectId = insertProject.run(
            ha.id,
            p.code,
            p.name,
            p.active ? 1 : 0,
          ).lastInsertRowid;
          for (const wp of p.packages) {
            const id = insertPackage.run(
              projectId,
              wp.code,
              wp.name,
              wp.active ? 1 : 0,
              wp.budgetQuarters,
            ).lastInsertRowid;
            packageIds.set(wp.id, Number(id));
          }
        }

        const insertBooking = db.prepare(
          `INSERT INTO booking (user_id, date, work_package_id, quarters, comment)
           VALUES (?, ?, ?, ?, ?)`,
        );
        for (const b of data.bookings)
          insertBooking.run(ha.id, b.date, packageIds.get(b.workPackageId)!, b.quarters, b.comment);

        const insertEntitlement = db.prepare(
          'INSERT INTO vacation_entitlement (user_id, valid_from, days_per_year) VALUES (?, ?, ?)',
        );
        for (const e of data.vacationEntitlements)
          insertEntitlement.run(ha.id, e.validFrom, e.daysPerYear);

        const insertCarryover = db.prepare(
          'INSERT INTO vacation_carryover (user_id, year, days, expires_on) VALUES (?, ?, ?, ?)',
        );
        for (const c of data.vacationCarryovers)
          insertCarryover.run(ha.id, c.year, c.days, c.expiresOn);
      });
    } catch (error) {
      if (error instanceof Error && /constraint failed/i.test(error.message))
        throw badRequest(
          `Die Datensicherung enthält widersprüchliche Daten (${error.message})`,
          'INVALID_IMPORT',
        );
      throw error;
    }

    return {
      user: this.time.findUser(ha.id)!,
      counts: {
        schedules: data.schedules.length,
        days: data.days.length,
        stamps: data.stamps.length,
        projects: data.projects.length,
        packages: data.projects.reduce((n, p) => n + p.packages.length, 0),
        bookings: data.bookings.length,
        vacationEntitlements: data.vacationEntitlements.length,
        vacationCarryovers: data.vacationCarryovers.length,
      },
    };
  }
}
