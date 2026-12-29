import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  WEEKDAYS,
  type ImportResult,
  type Location,
  type Region,
  type Schedule,
  type User,
  type UserExport,
  type VacationCarryover,
  type VacationEntitlement,
  type Weekday,
} from '../../../../shared/api-types';
import { apiErrorMessage } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import {
  WEEKDAY_LABELS,
  formatDate,
  formatDays,
  formatDuration,
  formatMonthDay,
  localIsoDate,
  parseDays,
  parseHours,
  parseMonthDay,
  parseOptionalDays,
} from '../../core/format';
import { SessionService } from '../../core/session.service';

/**
 * Persönliche Einstellungen, Arbeitszeitmodelle und Urlaubsanspruch (jeweils mit Gültigkeit ab
 * Datum), Übertrag aus dem Vorjahr und Datensicherung.
 */
@Component({
  selector: 'app-settings',
  imports: [FormsModule],
  templateUrl: './settings.component.html',
  styles: `
    .days {
      display: flex;
      flex-wrap: wrap;
      gap: 0.6rem;
      border: none;
      padding: 0;
      margin: 0;
      font-size: 0.85rem;
    }
    .check {
      display: block;
      margin: 1rem 0;
      font-size: 0.9rem;
    }
    .saved {
      margin-left: 0.75rem;
      color: var(--app-success-text);
      font-size: 0.9rem;
    }
    .backup-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.6rem;
      align-items: center;
    }
    .file-input {
      position: absolute;
      width: 1px;
      height: 1px;
      opacity: 0;
      pointer-events: none;
    }
    .backup-result {
      margin: 0.75rem 0 0;
      color: var(--app-success-text);
      font-size: 0.9rem;
    }
  `,
})
export default class SettingsComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);

  readonly weekdays = WEEKDAYS;
  readonly weekdayLabels = WEEKDAY_LABELS;
  readonly fmtDate = formatDate;
  readonly fmtDuration = formatDuration;
  readonly fmtDays = formatDays;

  readonly regions = signal<Region[]>([]);
  readonly schedules = signal<Schedule[]>([]);
  readonly entitlements = signal<VacationEntitlement[]>([]);
  readonly carryovers = signal<VacationCarryover[]>([]);
  readonly error = signal<string | null>(null);
  readonly saved = signal(false);
  readonly expirySaved = signal(false);
  /** Ergebnis des letzten Imports (Erfolgsmeldung) */
  readonly restored = signal<string | null>(null);
  readonly busy = signal(false);

  // Persönliche Einstellungen
  region = '';
  trackingStart = '';
  openingHours = '0';
  /** Leer = nicht angegeben */
  openingVacation = '';
  autoBreak = true;
  defaultLocation: Location = 'office';
  /** 24.12. und 31.12. als halbe Feiertage */
  halfHolidays = false;

  // Neues Arbeitszeitmodell
  validFrom = localIsoDate(new Date());
  weeklyHours = '40';
  readonly workdays = signal<Weekday[]>(['mon', 'tue', 'wed', 'thu', 'fri']);

  // Neuer Urlaubsanspruch
  private readonly currentYear = Number(localIsoDate(new Date()).slice(0, 4));
  entitlementFrom = `${this.currentYear}-01-01`;
  entitlementDays = '30';

  /** Verfall des automatischen Übertrags als `TT.MM.`; leer = verfällt nicht */
  carryoverExpiry = '';

  // Abweichender Übertrag für ein Jahr
  carryoverYear = this.currentYear;
  carryoverDays = '';
  carryoverExpires = '';

  constructor() {
    const user = this.session.user();
    if (user) this.applyUser(user);
    this.api.regions().subscribe((r) => this.regions.set(r));
    this.loadSchedules();
    this.loadVacation();
  }

  private applyUser(user: User): void {
    this.region = user.region;
    this.trackingStart = user.trackingStart;
    this.openingHours = String(user.openingBalanceMinutes / 60).replace('.', ',');
    this.openingVacation =
      user.openingVacationDays === null ? '' : formatDays(user.openingVacationDays);
    this.carryoverExpiry = user.carryoverExpiry ? formatMonthDay(user.carryoverExpiry) : '';
    this.autoBreak = user.autoBreak;
    this.halfHolidays = user.halfHolidays;
    this.onCarryoverYearChange();
    this.defaultLocation = user.defaultLocation;
  }

  private loadSchedules(): void {
    this.api.schedules().subscribe((s) => {
      this.schedules.set(s);
      const latest = s.at(-1);
      if (latest) {
        this.weeklyHours = String(latest.weeklyMinutes / 60).replace('.', ',');
        this.workdays.set([...latest.workdays]);
      }
    });
  }

  private loadVacation(): void {
    this.api.vacationEntitlements().subscribe((e) => {
      this.entitlements.set(e);
      const latest = e.at(-1);
      if (latest) this.entitlementDays = formatDays(latest.daysPerYear);
    });
    this.api.vacationCarryovers().subscribe((c) => this.carryovers.set(c));
  }

  private fail(err: unknown): void {
    this.error.set(apiErrorMessage(err, 'Speichern fehlgeschlagen'));
  }

  saveSettings(): void {
    const openingBalanceMinutes = parseHours(this.openingHours);
    if (openingBalanceMinutes === null) {
      this.error.set('Bitte einen gültigen Übertrag eingeben');
      return;
    }
    const openingVacationDays = parseOptionalDays(this.openingVacation);
    if (openingVacationDays === undefined) {
      this.error.set('Bitte einen gültigen Resturlaub eingeben (ganze oder halbe Tage)');
      return;
    }
    this.error.set(null);
    this.api
      .updateSettings({
        region: this.region,
        trackingStart: this.trackingStart,
        openingBalanceMinutes,
        openingVacationDays,
        autoBreak: this.autoBreak,
        defaultLocation: this.defaultLocation,
        halfHolidays: this.halfHolidays,
      })
      .subscribe({
        next: (user) => {
          this.session.user.set(user);
          this.saved.set(true);
          setTimeout(() => this.saved.set(false), 2500);
        },
        error: (err: unknown) => this.fail(err),
      });
  }

  toggleDay(day: Weekday): void {
    this.workdays.update((days) =>
      days.includes(day) ? days.filter((d) => d !== day) : [...days, day],
    );
  }

  addSchedule(): void {
    const weeklyMinutes = parseHours(this.weeklyHours);
    if (weeklyMinutes === null) {
      this.error.set('Bitte gültige Wochenstunden eingeben');
      return;
    }
    this.error.set(null);
    this.api
      .saveSchedule({ validFrom: this.validFrom, weeklyMinutes, workdays: this.workdays() })
      .subscribe({ next: (s) => this.schedules.set(s), error: (err: unknown) => this.fail(err) });
  }

  deleteSchedule(schedule: Schedule): void {
    if (!confirm(`Arbeitszeitmodell ab ${formatDate(schedule.validFrom)} löschen?`)) return;
    this.api.deleteSchedule(schedule.id).subscribe({
      next: () => this.schedules.update((list) => list.filter((s) => s.id !== schedule.id)),
      error: (err: unknown) => this.fail(err),
    });
  }

  addEntitlement(): void {
    const daysPerYear = parseDays(this.entitlementDays);
    if (daysPerYear === null) {
      this.error.set('Bitte gültige Urlaubstage eingeben (ganze oder halbe Tage)');
      return;
    }
    this.error.set(null);
    this.api.saveVacationEntitlement({ validFrom: this.entitlementFrom, daysPerYear }).subscribe({
      next: (e) => this.entitlements.set(e),
      error: (err: unknown) => this.fail(err),
    });
  }

  deleteEntitlement(e: VacationEntitlement): void {
    if (!confirm(`Urlaubsanspruch ab ${formatDate(e.validFrom)} löschen?`)) return;
    this.api.deleteVacationEntitlement(e.id).subscribe({
      next: () => this.entitlements.update((list) => list.filter((x) => x.id !== e.id)),
      error: (err: unknown) => this.fail(err),
    });
  }

  saveCarryoverExpiry(): void {
    const carryoverExpiry = parseMonthDay(this.carryoverExpiry);
    if (carryoverExpiry === undefined) {
      this.error.set('Bitte Tag und Monat eingeben, z. B. 31.03. (29.02. ist nicht möglich)');
      return;
    }
    this.error.set(null);
    this.api.updateSettings({ carryoverExpiry }).subscribe({
      next: (user) => {
        this.session.user.set(user);
        this.carryoverExpiry = user.carryoverExpiry ? formatMonthDay(user.carryoverExpiry) : '';
        this.onCarryoverYearChange();
        this.expirySaved.set(true);
        setTimeout(() => this.expirySaved.set(false), 2500);
      },
      error: (err: unknown) => this.fail(err),
    });
  }

  /** Verfallsdatum im gewählten Jahr laut Einstellung vorbelegen (leer = verfällt nicht). */
  onCarryoverYearChange(): void {
    const expiry = this.session.user()?.carryoverExpiry;
    this.carryoverExpires = expiry ? `${this.carryoverYear}-${expiry}` : '';
  }

  saveCarryover(): void {
    const days = parseDays(this.carryoverDays);
    if (days === null) {
      this.error.set('Bitte gültige Übertragstage eingeben (ganze oder halbe Tage)');
      return;
    }
    this.error.set(null);
    this.api
      .saveVacationCarryover(Number(this.carryoverYear), {
        days,
        expiresOn: this.carryoverExpires || null,
      })
      .subscribe({ next: (c) => this.carryovers.set(c), error: (err: unknown) => this.fail(err) });
  }

  deleteCarryover(c: VacationCarryover): void {
    if (!confirm(`Übertrag für ${c.year} löschen?`)) return;
    this.api.deleteVacationCarryover(c.year).subscribe({
      next: () => this.carryovers.update((list) => list.filter((x) => x.year !== c.year)),
      error: (err: unknown) => this.fail(err),
    });
  }

  /** Lädt alle eigenen Daten als JSON-Datei herunter. */
  exportData(): void {
    this.error.set(null);
    this.api.exportData().subscribe({
      next: (data) => this.download(data),
      error: (err: unknown) => this.error.set(apiErrorMessage(err, 'Export fehlgeschlagen')),
    });
  }

  private download(data: UserExport): void {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `zeiterfassung-${data.exportedAt.slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  /** Liest die gewählte Sicherungsdatei und ersetzt nach Rückfrage alle eigenen Daten. */
  async importFile(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.error.set(null);
    this.restored.set(null);
    let data: unknown;
    try {
      data = JSON.parse(await file.text());
    } catch {
      this.error.set('Die Datei ist keine gültige JSON-Datensicherung');
      return;
    }
    if (
      !confirm(
        `Alle deine Daten (Einstellungen, Stempel, Buchungen, Projekte) durch den Inhalt von ` +
          `„${file.name}“ ersetzen? Das lässt sich nicht rückgängig machen.`,
      )
    )
      return;
    this.busy.set(true);
    this.api.importData(data).subscribe({
      next: (result) => {
        this.busy.set(false);
        this.session.user.set(result.user);
        this.applyUser(result.user);
        this.loadSchedules();
        this.loadVacation();
        this.restored.set(restoredMessage(result));
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.error.set(apiErrorMessage(err, 'Import fehlgeschlagen'));
      },
    });
  }

  dailyMinutes(s: Schedule): number {
    return s.workdays.length ? Math.round(s.weeklyMinutes / s.workdays.length) : 0;
  }

  dayList(s: Schedule): string {
    return s.workdays.map((d) => WEEKDAY_LABELS[d]).join(', ');
  }
}

function restoredMessage({ counts }: ImportResult): string {
  return (
    `Wiederhergestellt: ${counts.stamps} Stempel, ${counts.bookings} Buchungen, ` +
    `${counts.days} Tage, ${counts.projects} Projekte mit ${counts.packages} Arbeitspaketen, ` +
    `${counts.schedules} Arbeitszeitmodelle, ${counts.vacationEntitlements} Urlaubsansprüche, ` +
    `${counts.vacationCarryovers} Urlaubsüberträge.`
  );
}
