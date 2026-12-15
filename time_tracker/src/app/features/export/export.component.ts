import { Component, computed, inject, signal } from '@angular/core';
import type { HomeOfficeYear, MonthReport, MonthReportDay } from '../../../../shared/api-types';
import { addDays, endOfMonth } from '../../../../shared/time-calc';
import { apiErrorMessage } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import {
  DAY_TYPE_LABELS,
  LOCATION_LABELS,
  WEEKDAY_LABELS,
  formatDate,
  formatDuration,
  formatMonth,
  formatStampEnd,
  localIsoDate,
} from '../../core/format';

const BOM = '﻿';

/** Monat `YYYY-MM` um `offset` Monate verschoben */
export function shiftMonth(month: string, offset: -1 | 1): string {
  const first = `${month}-01`;
  return (offset < 0 ? addDays(first, -1) : addDays(endOfMonth(first), 1)).slice(0, 7);
}

/** Speichert Text als Datei; CSV erhält ein BOM, damit Excel Umlaute erkennt. */
export function saveFile(name: string, text: string, type = 'text/csv;charset=utf-8'): void {
  // Der Browser entfernt das BOM der Antwort beim Dekodieren – hier wieder ergänzen.
  const content = text.startsWith(BOM) ? text : BOM + text;
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Export: druckbarer Monatsbericht (Stundenzettel, „Als PDF speichern“ im Druckdialog),
 * CSV-Export der Tage und Projektbuchungen sowie die Jahresliste der Home-Office-Tage.
 */
@Component({
  selector: 'app-export',
  templateUrl: './export.component.html',
  styleUrl: './export.component.css',
})
export default class ExportComponent {
  private readonly api = inject(ApiService);

  readonly fmtDate = formatDate;
  readonly fmtDuration = formatDuration;
  readonly fmtStampEnd = formatStampEnd;
  readonly dayTypes = DAY_TYPE_LABELS;
  readonly locations = LOCATION_LABELS;
  readonly weekdays = WEEKDAY_LABELS;

  readonly today = localIsoDate(new Date());
  readonly month = signal(this.today.slice(0, 7));
  readonly year = signal(Number(this.today.slice(0, 4)));
  readonly report = signal<MonthReport | null>(null);
  readonly homeOffice = signal<HomeOfficeYear | null>(null);
  readonly error = signal<string | null>(null);
  readonly monthTitle = computed(() => formatMonth(`${this.month()}-01`));

  constructor() {
    this.loadMonth();
    this.loadYear();
  }

  loadMonth(): void {
    this.api.monthReport(this.month()).subscribe({
      next: (r) => {
        this.report.set(r);
        this.error.set(null);
      },
      error: (err: unknown) =>
        this.error.set(apiErrorMessage(err, 'Monatsbericht konnte nicht geladen werden')),
    });
  }

  loadYear(): void {
    this.api.homeOffice(this.year()).subscribe({
      next: (h) => this.homeOffice.set(h),
      error: (err: unknown) =>
        this.error.set(apiErrorMessage(err, 'Home-Office-Tage konnten nicht geladen werden')),
    });
  }

  shiftMonth(offset: -1 | 1): void {
    this.month.set(shiftMonth(this.month(), offset));
    this.loadMonth();
  }

  shiftYear(offset: -1 | 1): void {
    this.year.update((y) => y + offset);
    this.loadYear();
  }

  print(): void {
    window.print();
  }

  /** Ort nur an Tagen mit Arbeitszeit (wie in der Home-Office-Zählung) */
  location(day: MonthReportDay): string {
    return day.location && day.calc.netMinutes > 0 ? this.locations[day.location] : '';
  }

  /** Tag ohne Soll und ohne Arbeitszeit (Wochenende, vor dem Startdatum) */
  isQuiet(day: MonthReportDay): boolean {
    return day.untracked || (day.targetMinutes === 0 && day.calc.netMinutes === 0);
  }

  downloadDays(): void {
    const r = this.report();
    if (r) this.csv('days.csv', { from: r.from, to: r.to }, `zeiterfassung-tage-${r.month}.csv`);
  }

  downloadBookings(): void {
    const r = this.report();
    if (r)
      this.csv(
        'bookings.csv',
        { from: r.from, to: r.to },
        `zeiterfassung-buchungen-${r.month}.csv`,
      );
  }

  downloadHomeOffice(): void {
    const year = String(this.year());
    this.csv('home-office.csv', { year }, `zeiterfassung-home-office-${year}.csv`);
  }

  private csv(
    file: 'days.csv' | 'bookings.csv' | 'home-office.csv',
    params: Record<string, string>,
    name: string,
  ): void {
    this.api.exportCsv(file, params).subscribe({
      next: (text) => saveFile(name, text),
      error: (err: unknown) => this.error.set(apiErrorMessage(err, 'Export fehlgeschlagen')),
    });
  }
}
