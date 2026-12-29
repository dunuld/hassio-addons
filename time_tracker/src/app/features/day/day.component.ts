import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { Observable } from 'rxjs';
import {
  DAY_TYPES,
  HALF_DAY_TYPES,
  type Balance,
  type DayDetail,
  type DayType,
  type Location,
  type Project,
  type TimeStamp,
  type VacationAccount,
} from '../../../../shared/api-types';
import { addDays } from '../../../../shared/time-calc';
import { apiErrorMessage } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import {
  DAY_TYPE_LABELS,
  LOCATION_LABELS,
  WARNING_LABELS,
  formatDate,
  formatDateLong,
  formatDuration,
  formatQuarters,
  formatStampEnd,
  isNextDayEnd,
  localClockTime,
  localIsoDate,
  stampEndClock,
  stampEndFor,
} from '../../core/format';
import { VacationSummaryComponent } from '../../shared/vacation-summary.component';

/** Schnellwahl für Buchungen in Viertelstunden (0,25 / 0,5 / 1 / 2 h) */
const QUICK_QUARTERS = [1, 2, 4, 8];

/** Tagesansicht: Stempeln, Ort, Tagesart und Buchungen auf Arbeitspakete. */
@Component({
  selector: 'app-day',
  imports: [FormsModule, RouterLink, VacationSummaryComponent],
  templateUrl: './day.component.html',
  styleUrl: './day.component.css',
})
export default class DayComponent {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  readonly dayTypes = DAY_TYPES;
  readonly dayTypeLabels = DAY_TYPE_LABELS;
  readonly locationLabels = LOCATION_LABELS;
  readonly warningLabels = WARNING_LABELS;
  readonly quick = QUICK_QUARTERS;
  readonly fmtDuration = formatDuration;
  readonly fmtQuarters = formatQuarters;
  readonly fmtDate = formatDate;
  readonly endClock = stampEndClock;
  readonly nextDay = isNextDayEnd;

  readonly date = signal(localIsoDate(new Date()));
  readonly day = signal<DayDetail | null>(null);
  readonly projects = signal<Project[]>([]);
  readonly balance = signal<Balance | null>(null);
  /** Urlaubskonto des Jahres, in dem der angezeigte Tag liegt */
  readonly vacation = signal<VacationAccount | null>(null);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);

  /** Uhrzeit für Kommen/Gehen (vorbelegt mit „jetzt“, änderbar) */
  stampTime = localClockTime(new Date());
  private stampTimeEdited = false;

  // Formular „Stempel nachtragen“
  newStart = '';
  newEnd = '';

  // Formular „Buchung“
  bookingPackageId: number | null = null;
  readonly bookingQuarters = signal(4);
  bookingComment = '';

  readonly isToday = computed(() => this.date() === localIsoDate(new Date()));
  /** Nächster Stempel-Knopf beendet einen Stempel (heute oder offen seit gestern) */
  readonly clockingOut = computed(() => {
    const d = this.day();
    return !!d && (d.running || d.previousDayOpen !== null);
  });
  readonly title = computed(() => formatDateLong(this.date()));
  readonly remainingQuarters = computed(() => {
    const d = this.day();
    return d ? d.distributableQuarters - d.bookedQuarters : 0;
  });
  readonly activeProjects = computed(() =>
    this.projects()
      .filter((p) => p.active)
      .map((p) => ({ ...p, packages: p.packages.filter((wp) => wp.active) }))
      .filter((p) => p.packages.length > 0),
  );
  /** Saldo bis gestern plus heutige Differenz (nur in der Heute-Ansicht sinnvoll) */
  readonly balanceToday = computed(() => {
    const b = this.balance();
    const d = this.day();
    if (!b || !d) return null;
    return b.balanceMinutes + (d.date > b.asOf ? d.diffMinutes : 0);
  });

  constructor() {
    const route = inject(ActivatedRoute);
    route.paramMap.subscribe((params) => {
      this.date.set(params.get('date') ?? localIsoDate(new Date()));
      this.load();
      if (this.vacation()?.year !== this.year()) this.loadVacation();
    });
    this.api.projects().subscribe((p) => this.projects.set(p));

    // Laufende Zeit und vorgeschlagene Uhrzeit jede Minute aktualisieren
    const timer = setInterval(() => this.tick(), 60_000);
    // Beim Zurückkehren zum Panel sofort: Gestempelt wird evtl. auch per Knopf (Automation)
    const onVisible = () => {
      if (document.visibilityState === 'visible') this.tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    });
  }

  tick(): void {
    if (!this.stampTimeEdited) this.stampTime = localClockTime(new Date());
    // Heute immer (Stempel aus Automationen); gestern läuft die Zeit evtl. über Mitternacht weiter
    const today = localIsoDate(new Date());
    if (this.date() === today || (this.clockingOut() && this.date() >= addDays(today, -1)))
      this.load();
  }

  load(): void {
    this.api.day(this.date()).subscribe({
      next: (d) => this.day.set(d),
      error: (err: unknown) =>
        this.error.set(apiErrorMessage(err, 'Tag konnte nicht geladen werden')),
    });
    this.api.balance().subscribe((b) => this.balance.set(b));
  }

  private year(): number {
    return Number(this.date().slice(0, 4));
  }

  /** Urlaubskonto neu laden (beim Jahreswechsel und nach Änderung der Tagesart) */
  private loadVacation(): void {
    this.api.vacation(this.year()).subscribe((v) => this.vacation.set(v));
  }

  go(offset: number): void {
    this.navigate(addDays(this.date(), offset));
  }

  navigate(date: string): void {
    if (!date) return;
    void this.router.navigate(date === localIsoDate(new Date()) ? [''] : ['day', date]);
  }

  onStampTimeChange(): void {
    this.stampTimeEdited = true;
  }

  /** Führt eine Änderung aus, übernimmt den neuen Tag und zeigt Fehler an. */
  private run(request: Observable<DayDetail>, done?: () => void): void {
    this.busy.set(true);
    this.error.set(null);
    request.subscribe({
      next: (d) => {
        this.busy.set(false);
        this.day.set(d);
        done?.();
        this.api.balance().subscribe((b) => this.balance.set(b));
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.error.set(apiErrorMessage(err, 'Speichern fehlgeschlagen'));
      },
    });
  }

  // --- Stempeln ---

  stamp(): void {
    this.run(this.api.stamp(this.date(), this.stampTime), () => {
      this.stampTimeEdited = false;
      this.stampTime = localClockTime(new Date());
    });
  }

  /** Gehen vor Kommen bedeutet „nach Mitternacht“ (Folgetag). */
  private endFor(start: string, end: string): string | null {
    return end ? stampEndFor(start, end) : null;
  }

  saveStamp(stamp: TimeStamp, start: string, end: string): void {
    this.run(this.api.updateStamp(stamp.id, { start, end: this.endFor(start, end) }));
  }

  deleteStamp(stamp: TimeStamp): void {
    const end = stamp.end ? formatStampEnd(stamp.end) : 'läuft';
    if (!confirm(`Stempel ${stamp.start} – ${end} löschen?`)) return;
    this.run(this.api.deleteStamp(stamp.id));
  }

  addStamp(): void {
    this.run(
      this.api.addStamp(this.date(), {
        start: this.newStart,
        end: this.endFor(this.newStart, this.newEnd),
      }),
      () => {
        this.newStart = '';
        this.newEnd = '';
      },
    );
  }

  // --- Tag ---

  setLocation(location: Location): void {
    this.run(this.api.updateDay(this.date(), { location }));
  }

  setDayType(value: string): void {
    this.run(this.api.updateDay(this.date(), { dayType: value ? (value as DayType) : null }), () =>
      this.loadVacation(),
    );
  }

  saveNote(note: string): void {
    if ((this.day()?.note ?? '') === note.trim()) return;
    this.run(this.api.updateDay(this.date(), { note }));
  }

  // --- Buchungen ---

  setQuarters(quarters: number): void {
    this.bookingQuarters.set(Math.max(1, Math.min(96, quarters)));
  }

  fillRemaining(): void {
    if (this.remainingQuarters() > 0) this.bookingQuarters.set(this.remainingQuarters());
  }

  addBooking(): void {
    if (!this.bookingPackageId) {
      this.error.set('Bitte ein Arbeitspaket wählen');
      return;
    }
    this.run(
      this.api.addBooking(this.date(), {
        workPackageId: Number(this.bookingPackageId),
        quarters: this.bookingQuarters(),
        comment: this.bookingComment || null,
      }),
      () => {
        this.bookingComment = '';
        this.bookingQuarters.set(4);
      },
    );
  }

  changeBooking(id: number, quarters: number): void {
    if (quarters < 1) return;
    this.run(this.api.updateBooking(id, { quarters }));
  }

  deleteBooking(id: number): void {
    this.run(this.api.deleteBooking(id));
  }

  /** Tagesart ohne manuelle Angabe: Feiertagsname (halber Feiertag mit „½“) oder Arbeitstag */
  autoLabel(d: DayDetail): string {
    if (!d.holidayName) return DAY_TYPE_LABELS.work;
    return d.halfHoliday ? `½ ${d.holidayName}` : d.holidayName;
  }

  /** Umfang „ganz/halb“ gibt es nur für manuell gesetzten Urlaub, Gleittag und Feiertag. */
  canBeHalf(d: DayDetail): boolean {
    return d.dayTypeManual && (HALF_DAY_TYPES as readonly DayType[]).includes(d.dayType);
  }

  setHalfDay(value: string): void {
    this.run(this.api.updateDay(this.date(), { halfDay: value === 'half' }), () =>
      this.loadVacation(),
    );
  }

  /** Klasse der Verteil-Ampel */
  distributionClass(): string {
    const r = this.remainingQuarters();
    if (r === 0) return 'ok';
    return r > 0 ? 'warn' : 'error';
  }

  signClass(minutes: number): string {
    if (minutes > 0) return 'positive';
    return minutes < 0 ? 'negative' : '';
  }
}
