import type { IsoDate, Location, StampInput, User } from '../../../shared/api-types.js';
import {
  DAY_MINUTES,
  addDays,
  clockToMinutes,
  formatStampEnd,
  isNextDayEnd,
  stampEndClock,
  stampEndFor,
} from '../../../shared/time-calc.js';
import { transaction, type Database } from '../db/database.js';
import { badRequest, conflict } from '../http-error.js';
import { toStamp, type TimeService } from './time.service.js';

/**
 * Längster Stempel vom Vortag, den eine Automation noch beendet. Darüber wurde das Ausstempeln
 * vermutlich vergessen – ein Knopfdruck am nächsten Morgen soll dann keine 24-h-Schicht buchen.
 */
export const MAX_AUTOMATION_SHIFT_MINUTES = 16 * 60;

export type StampAction = 'in' | 'out' | 'toggle';
export type StampResult = 'in' | 'out' | 'unchanged';

/** Legt den Tag mit Standard-Ort an, falls er noch nicht existiert. */
export function ensureDay(db: Database, user: User, date: IsoDate): void {
  db.prepare(
    `INSERT INTO work_day (user_id, date, location) VALUES (?, ?, ?)
     ON CONFLICT (user_id, date) DO UPDATE SET location = COALESCE(work_day.location, excluded.location)`,
  ).run(user.id, date, user.defaultLocation);
}

/**
 * Prüft, dass ein Stempelpaar gültig ist und sich mit keinem anderen überschneidet – auch nicht
 * über Mitternacht hinweg mit Stempeln des Vor- und Folgetags. Ein offener Stempel belegt den
 * Rest seines Tages.
 */
export function assertNoOverlap(
  db: Database,
  user: User,
  date: IsoDate,
  s: StampInput,
  ignoreId = 0,
) {
  const start = clockToMinutes(s.start);
  const end = s.end === null ? DAY_MINUTES : clockToMinutes(s.end);
  if (s.end !== null && end <= start) throw badRequest('Gehen muss nach Kommen liegen');
  if (end - start >= DAY_MINUTES)
    throw badRequest('Gehen muss weniger als 24 Stunden nach Kommen liegen');
  const offsets = new Map([
    [addDays(date, -1), -DAY_MINUTES],
    [date, 0],
    [addDays(date, 1), DAY_MINUTES],
  ]);
  const others = db
    .prepare('SELECT * FROM time_stamp WHERE user_id = ? AND date IN (?, ?, ?) AND id <> ?')
    .all(user.id, ...offsets.keys(), ignoreId);
  for (const row of others) {
    const o = toStamp(row);
    const offset = offsets.get(String(row['date']))!;
    const oStart = clockToMinutes(o.start) + offset;
    const oEnd = (o.end === null ? DAY_MINUTES : clockToMinutes(o.end)) + offset;
    if (start < oEnd && oStart < end) {
      const day = offset < 0 ? ' am Vortag' : offset > 0 ? ' am Folgetag' : '';
      const until = o.end === null ? 'läuft' : formatStampEnd(o.end);
      throw conflict(`Überschneidung mit ${o.start} – ${until}${day}`, 'OVERLAP');
    }
  }
}

/** Kommen/Gehen – gemeinsam genutzt von Panel und Automationen. */
export class StampService {
  constructor(
    private readonly db: Database,
    private readonly time: TimeService,
  ) {}

  /**
   * Schließt den offenen Stempel oder öffnet einen neuen. Gehen vor dem Kommen bedeutet „nach
   * Mitternacht“ (bis jetzt); ein offener Stempel des Vortags wird mit Gehen nach Mitternacht
   * beendet und zählt zum Vortag.
   */
  toggle(user: User, date: IsoDate, at: string): 'in' | 'out' {
    return transaction(this.db, () => this.toggleStamp(user, date, at));
  }

  /**
   * Stempeln aus einer Automation. `in` und `out` sind wiederholbar: Ist der Zustand schon
   * erreicht, passiert nichts. `location` wird nur beim Kommen für den Tag übernommen.
   */
  automate(
    user: User,
    action: StampAction,
    location: Location | null,
    date: IsoDate,
    at: string,
  ): StampResult {
    return transaction(this.db, () => {
      const open = this.openStamp(user);
      if (action === 'out' && !open) return 'unchanged';
      if (action === 'in' && open) {
        if (open.date === date) return 'unchanged';
        throw conflict(
          `Offener Stempel vom ${open.date} ${open.start} – bitte zuerst ausstempeln`,
          'OPEN_STAMP',
        );
      }
      if (open && open.date === addDays(date, -1)) {
        const minutes = clockToMinutes(at) + DAY_MINUTES - clockToMinutes(open.start);
        if (minutes > MAX_AUTOMATION_SHIFT_MINUTES)
          throw conflict(
            `Offener Stempel vom ${open.date} ${open.start} ist länger als ` +
              `${MAX_AUTOMATION_SHIFT_MINUTES / 60} Stunden – bitte im Panel korrigieren`,
            'OPEN_STAMP',
          );
      }
      const result = this.toggleStamp(user, date, at);
      if (result === 'in' && location)
        this.db
          .prepare('UPDATE work_day SET location = ? WHERE user_id = ? AND date = ?')
          .run(location, user.id, date);
      return result;
    });
  }

  private openStamp(user: User) {
    const row = this.db
      .prepare('SELECT * FROM time_stamp WHERE user_id = ? AND end_time IS NULL')
      .get(user.id);
    return row ? { ...toStamp(row), date: String(row['date']) } : null;
  }

  /** Liegt das Ende eines Stempels vom Tag `date` (ggf. nach Mitternacht) in der Zukunft? */
  private isFuture(date: IsoDate, end: string): boolean {
    const endDate = isNextDayEnd(end) ? addDays(date, 1) : date;
    const today = this.time.today();
    return endDate > today || (endDate === today && stampEndClock(end) > this.time.nowClock());
  }

  private toggleStamp(user: User, date: IsoDate, at: string): 'in' | 'out' {
    const open = this.openStamp(user);
    if (!open) {
      assertNoOverlap(this.db, user, date, { start: at, end: null });
      this.db
        .prepare('INSERT INTO time_stamp (user_id, date, start_time) VALUES (?, ?, ?)')
        .run(user.id, date, at);
      ensureDay(this.db, user, date);
      return 'in';
    }
    if (open.date === addDays(date, -1)) {
      if (at >= open.start)
        throw conflict(
          `Offener Stempel vom ${open.date} ${open.start} liegt mehr als 24 Stunden zurück – bitte dort ausstempeln`,
          'OPEN_STAMP',
        );
    } else if (open.date !== date) {
      throw conflict(
        `Offener Stempel vom ${open.date} – bitte dort zuerst ausstempeln`,
        'OPEN_STAMP',
      );
    }
    const end = stampEndFor(open.start, at);
    if (end === open.start) throw badRequest('Gehen muss nach Kommen liegen');
    if (isNextDayEnd(end) && this.isFuture(open.date, end))
      throw badRequest(
        open.date === date
          ? 'Gehen muss nach Kommen liegen'
          : 'Gehen darf nicht in der Zukunft liegen',
      );
    assertNoOverlap(this.db, user, open.date, { start: open.start, end }, open.id);
    this.db.prepare('UPDATE time_stamp SET end_time = ? WHERE id = ?').run(end, open.id);
    return 'out';
  }
}
