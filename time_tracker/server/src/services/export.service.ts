import type {
  DaySummary,
  HomeOfficeYear,
  IsoDate,
  MonthReport,
  MonthReportDay,
  TimeStamp,
  User,
} from '../../../shared/api-types.js';
import {
  addDays,
  clockToMinutes,
  endOfMonth,
  formatStampEnd,
  weekdayOf,
} from '../../../shared/time-calc.js';
import { decimal, hours, toCsv } from '../csv.js';
import type { Database } from '../db/database.js';
import type { ReportService } from './report.service.js';
import { isWorkedDay, toStamp, type TimeService } from './time.service.js';

const DAY_TYPE_NAMES = {
  work: 'Arbeitstag',
  vacation: 'Urlaub',
  sick: 'Krank',
  holiday: 'Feiertag',
  flex: 'Gleittag',
} as const;

const LOCATION_NAMES = { home: 'Home Office', office: 'Office' } as const;

const WEEKDAY_NAMES = {
  mon: 'Mo',
  tue: 'Di',
  wed: 'Mi',
  thu: 'Do',
  fri: 'Fr',
  sat: 'Sa',
  sun: 'So',
} as const;

/** z. B. `Urlaub`, `½ Urlaub`, `½ Feiertag (Heiligabend)` */
const dayTypeName = (d: DaySummary) => {
  const name = `${d.halfDay ? '½ ' : ''}${DAY_TYPE_NAMES[d.dayType]}`;
  return d.holidayName ? `${name} (${d.holidayName})` : name;
};

/** `2026-11-10` → `10.11.2026` */
const germanDate = (date: IsoDate) =>
  `${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(0, 4)}`;

/** Monatsbericht, CSV-Exporte und Home-Office-Jahresliste – nur Daten des Benutzers. */
export class ExportService {
  constructor(
    private readonly db: Database,
    private readonly time: TimeService,
    private readonly report: ReportService,
  ) {}

  /** Tage mit erstem Kommen, letztem Gehen und Pause */
  days(user: User, from: IsoDate, to: IsoDate): MonthReportDay[] {
    const stamps = new Map<IsoDate, TimeStamp[]>();
    for (const row of this.db
      .prepare(
        'SELECT * FROM time_stamp WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY start_time',
      )
      .all(user.id, from, to)) {
      const date = String(row['date']);
      stamps.set(date, [...(stamps.get(date) ?? []), toStamp(row)]);
    }
    return this.time.summaries(user, from, to).map((day) => {
      const list = stamps.get(day.date) ?? [];
      const open = list.some((s) => s.end === null);
      const ends = list.map((s) => s.end).filter((e): e is string => e !== null);
      // Ende ab 24:00 liegt am Folgetag – als Zahl vergleichen, nicht als Text ('9:00' > '24:00')
      const lastEnd = ends.length
        ? ends.reduce((a, b) => (clockToMinutes(b) > clockToMinutes(a) ? b : a))
        : null;
      return {
        ...day,
        firstStart: list[0]?.start ?? null,
        lastEnd: open ? null : lastEnd,
        breakMinutes: day.calc.breakTakenMinutes + day.calc.breakDeductedMinutes,
      };
    });
  }

  /** Monatsbericht für `month` (`YYYY-MM`) */
  monthReport(user: User, month: string): MonthReport {
    const from = `${month}-01`;
    const to = endOfMonth(from);
    const days = this.days(user, from, to);
    const { totals } = this.time.summary(user, from, to);
    return {
      month,
      from,
      to,
      displayName: user.displayName,
      asOf: this.time.today(),
      days,
      totals: { ...totals, breakMinutes: days.reduce((sum, d) => sum + d.breakMinutes, 0) },
      balanceBeforeMinutes: this.time.balance(user, addDays(from, -1)).balanceMinutes,
      balanceAfterMinutes: this.time.balance(user, to).balanceMinutes,
    };
  }

  /** Tage als CSV: Kommen/Gehen, Pause, Netto, Soll, Differenz, Ort, Tagesart */
  daysCsv(user: User, from: IsoDate, to: IsoDate): string {
    const rows = this.days(user, from, to)
      .filter((d) => !d.untracked)
      .map((d) => [
        germanDate(d.date),
        WEEKDAY_NAMES[d.weekday],
        dayTypeName(d),
        d.location && d.calc.netMinutes > 0 ? LOCATION_NAMES[d.location] : null,
        d.firstStart,
        d.lastEnd === null ? null : formatStampEnd(d.lastEnd),
        hours(d.breakMinutes),
        hours(d.calc.netMinutes),
        hours(d.targetMinutes),
        hours(d.diffMinutes),
        d.note,
      ]);
    return toCsv(
      [
        'Datum',
        'Wochentag',
        'Tagesart',
        'Ort',
        'Kommen',
        'Gehen',
        'Pause (h)',
        'Netto (h)',
        'Soll (h)',
        'Differenz (h)',
        'Notiz',
      ],
      rows,
      [2, 10],
    );
  }

  /** Buchungen auf Arbeitspakete als CSV (Stunden dezimal) */
  bookingsCsv(user: User, from: IsoDate, to: IsoDate): string {
    const rows = this.report
      .bookings(user, from, to)
      .map((b) => [
        germanDate(b.date),
        b.projectCode,
        b.projectName,
        b.workPackageCode,
        b.workPackageName,
        decimal(b.quarters / 4),
        b.comment,
      ]);
    return toCsv(
      ['Datum', 'Projektcode', 'Projekt', 'Paketcode', 'Arbeitspaket', 'Stunden', 'Kommentar'],
      rows,
      [1, 2, 3, 4, 6],
    );
  }

  /** Home-Office-Tage eines Jahres (Arbeitstage mit Arbeitszeit, Ort Home Office) */
  homeOffice(user: User, year: number): HomeOfficeYear {
    const { days, totals } = this.time.summary(user, `${year}-01-01`, `${year}-12-31`);
    return {
      year,
      homeDays: totals.homeDays,
      officeDays: totals.officeDays,
      days: days
        .filter((d) => isWorkedDay(d) && d.location === 'home')
        .map((d) => ({ date: d.date, netMinutes: d.calc.netMinutes })),
    };
  }

  homeOfficeCsv(user: User, year: number): string {
    const result = this.homeOffice(user, year);
    return toCsv(
      ['Datum', 'Wochentag', 'Netto (h)'],
      result.days.map((d) => [
        germanDate(d.date),
        WEEKDAY_NAMES[weekdayOf(d.date)],
        hours(d.netMinutes),
      ]),
    );
  }
}
