import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type {
  AbsencePreview,
  Balance,
  DaySummary,
  SummaryResponse,
  VacationAccount,
} from '../../../../shared/api-types';
import { addDays, endOfMonth, startOfMonth, startOfWeek } from '../../../../shared/time-calc';
import { apiErrorMessage } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import {
  LOCATION_ICONS,
  dayTypeLabel,
  WARNING_LABELS,
  WEEKDAY_LABELS,
  formatDate,
  formatDuration,
  formatMonth,
  formatQuarters,
  localIsoDate,
} from '../../core/format';
import { VacationSummaryComponent } from '../../shared/vacation-summary.component';
import { AbsenceComponent } from './absence.component';

interface Week {
  start: string;
  days: DaySummary[];
  netMinutes: number;
  targetMinutes: number;
  diffMinutes: number;
}

/** Monatsübersicht mit Wochensummen, Soll/Ist, Home-Office-Quote, Saldo und Urlaubskonto. */
@Component({
  selector: 'app-calendar',
  imports: [AbsenceComponent, VacationSummaryComponent],
  templateUrl: './calendar.component.html',
  styleUrl: './calendar.component.css',
})
export default class CalendarComponent {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  readonly locationIcons = LOCATION_ICONS;
  readonly weekdayLabels = WEEKDAY_LABELS;
  readonly fmtDate = formatDate;
  readonly fmtDuration = formatDuration;
  readonly fmtQuarters = formatQuarters;

  readonly today = localIsoDate(new Date());
  readonly month = signal(startOfMonth(this.today));
  readonly summary = signal<SummaryResponse | null>(null);
  readonly balance = signal<Balance | null>(null);
  /** Urlaubskonto des Jahres, in dem der angezeigte Monat liegt */
  readonly vacation = signal<VacationAccount | null>(null);
  readonly error = signal<string | null>(null);
  /** Dialog „Abwesenheit eintragen“ geöffnet */
  readonly absenceOpen = signal(false);
  /** Rückmeldung nach dem Eintragen einer Abwesenheit */
  readonly notice = signal<string | null>(null);

  readonly title = computed(() => formatMonth(this.month()));
  readonly weeks = computed<Week[]>(() => {
    const weeks: Week[] = [];
    for (const d of this.summary()?.days ?? []) {
      const start = startOfWeek(d.date);
      let week = weeks.at(-1);
      if (week?.start !== start) {
        week = { start, days: [], netMinutes: 0, targetMinutes: 0, diffMinutes: 0 };
        weeks.push(week);
      }
      week.days.push(d);
      week.netMinutes += d.calc.netMinutes;
      week.targetMinutes += d.targetMinutes;
      week.diffMinutes += d.diffMinutes;
    }
    return weeks;
  });
  readonly homeOfficeQuote = computed(() => {
    const t = this.summary()?.totals;
    const days = t ? t.homeDays + t.officeDays : 0;
    return t && days ? Math.round((t.homeDays / days) * 100) : null;
  });

  /** Vorbelegung des Dialogs: heute im aktuellen Monat, sonst der Monatserste */
  readonly absenceStart = computed(() =>
    this.today >= this.month() && this.today <= endOfMonth(this.month())
      ? this.today
      : this.month(),
  );

  constructor() {
    this.load();
    this.loadBalance();
  }

  private loadBalance(): void {
    this.api.balance().subscribe((b) => this.balance.set(b));
  }

  private year(): number {
    return Number(this.month().slice(0, 4));
  }

  /** Tagesart im Kalender: Feiertagsname (automatisch) bzw. Tagesart, halbe Tage mit „½“ */
  badge(d: DaySummary): string {
    if (d.holidayName && !d.dayTypeManual) return `${d.halfDay ? '½ ' : ''}${d.holidayName}`;
    return dayTypeLabel(d.dayType, d.halfDay);
  }

  openAbsence(): void {
    this.notice.set(null);
    this.absenceOpen.set(true);
  }

  /** Nach dem Eintragen: Monat, Saldo und Urlaubskonto neu laden. */
  absenceSaved(result: AbsencePreview): void {
    this.absenceOpen.set(false);
    const n = result.days.length;
    this.notice.set(
      `${dayTypeLabel(result.dayType, result.halfDay)} für ${n === 1 ? '1 Arbeitstag' : `${n} Arbeitstage`} eingetragen`,
    );
    this.vacation.set(null);
    this.load();
    this.loadBalance();
  }

  load(): void {
    const from = this.month();
    this.api.summary(from, endOfMonth(from)).subscribe({
      next: (s) => {
        this.summary.set(s);
        this.error.set(null);
      },
      error: (err: unknown) =>
        this.error.set(apiErrorMessage(err, 'Übersicht konnte nicht geladen werden')),
    });
    if (this.vacation()?.year !== this.year())
      this.api.vacation(this.year()).subscribe((v) => this.vacation.set(v));
  }

  shiftMonth(offset: number): void {
    const anchor = offset < 0 ? addDays(this.month(), -1) : addDays(endOfMonth(this.month()), 1);
    this.month.set(startOfMonth(anchor));
    this.load();
  }

  open(day: DaySummary): void {
    void this.router.navigate(day.date === this.today ? [''] : ['day', day.date]);
  }

  warnings(day: DaySummary): string {
    return day.calc.warnings.map((w) => WARNING_LABELS[w]).join(', ');
  }

  remaining(day: DaySummary): number {
    return day.distributableQuarters - day.bookedQuarters;
  }

  signClass(minutes: number): string {
    if (minutes > 0) return 'positive';
    return minutes < 0 ? 'negative' : '';
  }
}
