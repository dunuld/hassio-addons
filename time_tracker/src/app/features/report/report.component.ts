import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import type {
  DatedBooking,
  IsoDate,
  ProjectReport,
  ReportPackage,
  ReportProject,
} from '../../../../shared/api-types';
import {
  addDays,
  endOfMonth,
  endOfQuarter,
  isIsoDate,
  startOfMonth,
  startOfQuarter,
  startOfWeek,
} from '../../../../shared/time-calc';
import { apiErrorMessage } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import {
  formatDate,
  formatDateLong,
  formatMonth,
  formatQuarters,
  localIsoDate,
} from '../../core/format';

export type PeriodKind = 'week' | 'month' | 'quarter' | 'year' | 'custom';

export const PERIOD_LABELS: Record<PeriodKind, string> = {
  week: 'Woche',
  month: 'Monat',
  quarter: 'Quartal',
  year: 'Jahr',
  custom: 'Frei',
};

export interface Period {
  from: IsoDate;
  to: IsoDate;
}

/** Zeitraum der Art `kind`, in dem `anchor` liegt (Woche ab Montag). */
export function periodRange(kind: Exclude<PeriodKind, 'custom'>, anchor: IsoDate): Period {
  switch (kind) {
    case 'week': {
      const from = startOfWeek(anchor);
      return { from, to: addDays(from, 6) };
    }
    case 'month':
      return { from: startOfMonth(anchor), to: endOfMonth(anchor) };
    case 'quarter':
      return { from: startOfQuarter(anchor), to: endOfQuarter(anchor) };
    case 'year':
      return { from: `${anchor.slice(0, 4)}-01-01`, to: `${anchor.slice(0, 4)}-12-31` };
  }
}

/** Bezeichnung des Zeitraums, z. B. „November 2026“ oder „Q4 2026“. */
export function periodTitle(kind: PeriodKind, { from, to }: Period): string {
  switch (kind) {
    case 'month':
      return formatMonth(from);
    case 'quarter':
      return `Q${Math.floor(Number(from.slice(5, 7)) / 3) + 1} ${from.slice(0, 4)}`;
    case 'year':
      return from.slice(0, 4);
    default:
      return `${formatDate(from)} – ${formatDate(to)}`;
  }
}

/** Ausgewähltes Projekt oder Arbeitspaket für den Drill-down */
interface Selection {
  key: string;
  label: string;
  filter: { projectId?: number; packageId?: number };
}

/**
 * Auswertung je Projekt und Arbeitspaket über Woche, Monat, Quartal, Jahr oder einen freien
 * Zeitraum – mit Anteil an der Gesamtzeit, Budgetprognose und den einzelnen Buchungen.
 */
@Component({
  selector: 'app-report',
  imports: [FormsModule],
  templateUrl: './report.component.html',
  styleUrl: './report.component.css',
})
export default class ReportComponent {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  readonly kinds = Object.keys(PERIOD_LABELS) as PeriodKind[];
  readonly kindLabels = PERIOD_LABELS;
  readonly fmtQuarters = formatQuarters;
  readonly fmtDate = formatDate;
  readonly fmtDateLong = formatDateLong;

  readonly today = localIsoDate(new Date());
  readonly kind = signal<PeriodKind>('month');
  /** Stichtag für Woche/Monat/Quartal/Jahr */
  readonly anchor = signal(this.today);
  /** Freier Zeitraum */
  customFrom = startOfMonth(this.today);
  customTo = this.today;
  private readonly custom = signal<Period>({ from: this.customFrom, to: this.customTo });

  readonly report = signal<ProjectReport | null>(null);
  readonly selection = signal<Selection | null>(null);
  readonly bookings = signal<DatedBooking[] | null>(null);
  readonly error = signal<string | null>(null);

  readonly period = computed<Period>(() => {
    const kind = this.kind();
    return kind === 'custom' ? this.custom() : periodRange(kind, this.anchor());
  });
  readonly title = computed(() => periodTitle(this.kind(), this.period()));

  /** Projekte und Arbeitspakete mit Buchungen im Zeitraum */
  readonly rows = computed(() =>
    (this.report()?.projects ?? [])
      .filter((p) => p.quarters > 0)
      .map((p) => ({ ...p, packages: p.packages.filter((wp) => wp.quarters > 0) })),
  );

  /** Arbeitspakete mit Budget (aktiv oder im Zeitraum bebucht) */
  readonly budgets = computed(() =>
    (this.report()?.projects ?? []).flatMap((p) =>
      p.packages
        .filter((wp) => wp.budgetQuarters !== null && (wp.active || wp.quarters > 0))
        .map((wp) => ({ project: p, pkg: wp })),
    ),
  );

  constructor() {
    this.load();
  }

  load(): void {
    const { from, to } = this.period();
    this.selection.set(null);
    this.bookings.set(null);
    this.api.report(from, to).subscribe({
      next: (r) => {
        this.report.set(r);
        this.error.set(null);
      },
      error: (err: unknown) =>
        this.error.set(apiErrorMessage(err, 'Auswertung konnte nicht geladen werden')),
    });
  }

  setKind(kind: PeriodKind): void {
    if (kind === this.kind()) return;
    if (kind === 'custom') {
      const { from, to } = this.period();
      this.customFrom = from;
      this.customTo = to;
      this.custom.set({ from, to });
    } else if (this.kind() === 'custom') {
      this.anchor.set(this.customFrom);
    }
    this.kind.set(kind);
    this.load();
  }

  shift(offset: -1 | 1): void {
    const { from, to } = this.period();
    this.anchor.set(offset < 0 ? addDays(from, -1) : addDays(to, 1));
    this.load();
  }

  /** Übernimmt den freien Zeitraum, sobald beide Daten gültig sind. */
  applyCustom(): void {
    const from = this.customFrom;
    const to = this.customTo;
    if (!isIsoDate(from) || !isIsoDate(to)) return;
    if (to < from) {
      this.error.set('Das Ende muss nach dem Beginn liegen');
      return;
    }
    this.custom.set({ from, to });
    this.load();
  }

  /** Anteil an der Gesamtzeit des Zeitraums in Prozent */
  share(quarters: number): number {
    const total = this.report()?.totalQuarters ?? 0;
    return total ? Math.round((quarters / total) * 1000) / 10 : 0;
  }

  formatShare(quarters: number): string {
    return `${this.share(quarters).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %`;
  }

  /** Budgetverbrauch in Prozent */
  usage(pkg: ReportPackage): number {
    return pkg.budgetQuarters ? Math.round((pkg.bookedQuarters / pkg.budgetQuarters) * 100) : 0;
  }

  label(item: { code: string | null; name: string }): string {
    return item.code ? `${item.code} ${item.name}` : item.name;
  }

  selectProject(project: ReportProject): void {
    this.select({
      key: `project-${project.id}`,
      label: this.label(project),
      filter: { projectId: project.id },
    });
  }

  selectPackage(project: ReportProject, pkg: ReportPackage): void {
    this.select({
      key: `package-${pkg.id}`,
      label: `${this.label(project)} › ${this.label(pkg)}`,
      filter: { packageId: pkg.id },
    });
  }

  private select(selection: Selection): void {
    if (this.selection()?.key === selection.key) {
      this.closeDetails();
      return;
    }
    const { from, to } = this.period();
    this.selection.set(selection);
    this.bookings.set(null);
    this.api.reportBookings(from, to, selection.filter).subscribe({
      next: (b) => this.bookings.set(b),
      error: (err: unknown) =>
        this.error.set(apiErrorMessage(err, 'Buchungen konnten nicht geladen werden')),
    });
  }

  closeDetails(): void {
    this.selection.set(null);
    this.bookings.set(null);
  }

  openDay(date: IsoDate): void {
    void this.router.navigate(date === this.today ? [''] : ['day', date]);
  }
}
