import type {
  BudgetForecast,
  DatedBooking,
  IsoDate,
  ProjectReport,
  ReportPackage,
  ReportProject,
  User,
} from '../../../shared/api-types.js';
import { addDays, daysBetween } from '../../../shared/time-calc.js';
import type { Database } from '../db/database.js';
import { BOOKING_SELECT, toBooking, type TimeService } from './time.service.js';

type Row = Record<string, unknown>;

const str = (value: unknown): string | null => (value === null ? null : String(value));

export interface ForecastInput {
  budgetQuarters: number | null;
  /** Insgesamt gebucht (auch nach heute) */
  bookedQuarters: number;
  /** Bis einschließlich heute gebucht – Basis für das Tempo */
  pastQuarters: number;
  /** Erste Buchung bis einschließlich heute */
  firstBookingDate: IsoDate | null;
  today: IsoDate;
}

/**
 * Prognose bei gleichbleibendem Tempo. Das Tempo ist die bis heute gebuchte Zeit je
 * Kalenderwoche seit der ersten Buchung (mindestens eine Woche, damit ein einzelner Tag nicht
 * übermäßig hochgerechnet wird). Mit diesem Tempo wird das Restbudget ab heute aufgebraucht.
 * Arbeitspakete haben kein Enddatum – die Prognose endet daher immer beim Budget.
 */
export function budgetForecast(input: ForecastInput): BudgetForecast | null {
  const { budgetQuarters, bookedQuarters, pastQuarters, firstBookingDate, today } = input;
  if (budgetQuarters === null || firstBookingDate === null || pastQuarters <= 0) return null;
  const days = Math.max(7, daysBetween(firstBookingDate, today) + 1);
  const remaining = budgetQuarters - bookedQuarters;
  return {
    firstBookingDate,
    quartersPerWeek: Math.round((pastQuarters / days) * 7 * 100) / 100,
    // Resttage = Rest / (gebucht je Tag), ohne Rundungsfehler durch Zwischenergebnisse
    exhaustedOn:
      remaining <= 0 ? null : addDays(today, Math.ceil((remaining * days) / pastQuarters)),
  };
}

/** Auswertung der Buchungen je Projekt und Arbeitspaket über einen Zeitraum. */
export class ReportService {
  constructor(
    private readonly db: Database,
    private readonly time: TimeService,
  ) {}

  report(user: User, from: IsoDate, to: IsoDate): ProjectReport {
    const today = this.time.today();
    const packages = this.db
      .prepare(
        `SELECT wp.*,
                COALESCE((SELECT SUM(quarters) FROM booking b
                           WHERE b.work_package_id = wp.id AND b.date BETWEEN ? AND ?), 0) AS period,
                COALESCE((SELECT SUM(quarters) FROM booking b
                           WHERE b.work_package_id = wp.id), 0) AS booked,
                COALESCE((SELECT SUM(quarters) FROM booking b
                           WHERE b.work_package_id = wp.id AND b.date <= ?), 0) AS past,
                (SELECT MIN(date) FROM booking b
                  WHERE b.work_package_id = wp.id AND b.date <= ?) AS first_date
           FROM work_package wp JOIN project p ON p.id = wp.project_id
          WHERE p.user_id = ? ORDER BY wp.active DESC, wp.code IS NULL, wp.code, wp.name`,
      )
      .all(from, to, today, today, user.id)
      .map((row): ReportPackage => {
        const budgetQuarters =
          row['budget_quarters'] === null ? null : Number(row['budget_quarters']);
        const bookedQuarters = Number(row['booked']);
        return {
          id: Number(row['id']),
          projectId: Number(row['project_id']),
          code: str(row['code']),
          name: String(row['name']),
          active: Number(row['active']) === 1,
          quarters: Number(row['period']),
          budgetQuarters,
          bookedQuarters,
          remainingQuarters: budgetQuarters === null ? null : budgetQuarters - bookedQuarters,
          forecast: budgetForecast({
            budgetQuarters,
            bookedQuarters,
            pastQuarters: Number(row['past']),
            firstBookingDate: str(row['first_date']),
            today,
          }),
        };
      });

    const projects = this.db
      .prepare(
        'SELECT * FROM project WHERE user_id = ? ORDER BY active DESC, code IS NULL, code, name',
      )
      .all(user.id)
      .map((row): ReportProject => {
        const own = packages.filter((p) => p.projectId === Number(row['id']));
        return {
          id: Number(row['id']),
          code: str(row['code']),
          name: String(row['name']),
          active: Number(row['active']) === 1,
          quarters: own.reduce((sum, p) => sum + p.quarters, 0),
          packages: own,
        };
      });

    return {
      from,
      to,
      asOf: today,
      totalQuarters: projects.reduce((sum, p) => sum + p.quarters, 0),
      projects,
    };
  }

  /** Einzelne Buchungen im Zeitraum, optional nur eines Projekts oder Arbeitspakets. */
  bookings(
    user: User,
    from: IsoDate,
    to: IsoDate,
    filter: { projectId?: number; packageId?: number } = {},
  ): DatedBooking[] {
    const where = ['b.user_id = ?', 'b.date BETWEEN ? AND ?'];
    const params: (string | number)[] = [user.id, from, to];
    if (filter.projectId !== undefined) {
      where.push('p.id = ?');
      params.push(filter.projectId);
    }
    if (filter.packageId !== undefined) {
      where.push('wp.id = ?');
      params.push(filter.packageId);
    }
    return this.db
      .prepare(`${BOOKING_SELECT} WHERE ${where.join(' AND ')} ORDER BY b.date, p.name, wp.name`)
      .all(...params)
      .map((row: Row): DatedBooking => ({ ...toBooking(row), date: String(row['date']) }));
  }
}
