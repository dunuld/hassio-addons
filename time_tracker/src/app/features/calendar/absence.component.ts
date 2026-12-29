import { Component, inject, input, output, signal, type OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  ABSENCE_TYPES,
  HALF_DAY_TYPES,
  type AbsenceConflict,
  type AbsenceInput,
  type AbsencePreview,
  type AbsenceType,
  type DayType,
} from '../../../../shared/api-types';
import { formatStampEnd, isIsoDate } from '../../../../shared/time-calc';
import { apiErrorMessage } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import { DAY_TYPE_LABELS, dayTypeLabel, formatDateLong, formatQuarters } from '../../core/format';

/**
 * Dialog „Abwesenheit eintragen“: Urlaub, Krank oder Gleittag für einen Zeitraum – Urlaub und
 * Gleittag auch als halbe Tage, deren Stempel und Buchungen erhalten bleiben. Die Vorschau
 * zeigt die belegten Arbeitstage; Tage mit Stempeln oder Buchungen werden nur nach Bestätigung
 * überschrieben.
 */
@Component({
  selector: 'app-absence',
  imports: [FormsModule],
  templateUrl: './absence.component.html',
  styles: `
    h3 {
      margin: 0 0 0.75rem;
    }
    .preview {
      margin: 0.75rem 0;
    }
    .conflicts ul {
      margin: 0.4rem 0;
      padding-left: 1.2rem;
    }
    .check {
      display: block;
      margin-top: 0.5rem;
      font-weight: 500;
    }
    .actions {
      margin-top: 0.75rem;
    }
  `,
})
export class AbsenceComponent implements OnInit {
  private readonly api = inject(ApiService);

  /** Vorbelegung für „Von“ und „Bis“ */
  readonly start = input.required<string>();
  /** Nach dem Speichern (mit dem Ergebnis) */
  readonly saved = output<AbsencePreview>();
  readonly closed = output<void>();

  readonly types = ABSENCE_TYPES;
  readonly labels = DAY_TYPE_LABELS;
  readonly label = dayTypeLabel;
  readonly fmtDate = formatDateLong;
  readonly fmtQuarters = formatQuarters;

  from = '';
  to = '';
  dayType: AbsenceType = 'vacation';
  /** Umfang: halbe Tage (nur Urlaub und Gleittag) */
  halfDay = false;
  overwrite = false;

  readonly preview = signal<AbsencePreview | null>(null);
  readonly error = signal<string | null>(null);
  readonly saving = signal(false);
  /** Zählt Vorschau-Anfragen, damit eine verspätete Antwort keine neuere überschreibt. */
  private request = 0;

  ngOnInit(): void {
    this.from = this.start();
    this.to = this.start();
    this.refresh();
  }

  private input(): AbsenceInput | null {
    if (!isIsoDate(this.from) || !isIsoDate(this.to)) return null;
    const input: AbsenceInput = { from: this.from, to: this.to, dayType: this.dayType };
    return this.canBeHalf() && this.halfDay ? { ...input, halfDay: true } : input;
  }

  /** Umfang „ganz/halb“ gibt es für Urlaub und Gleittag, nicht für Krank. */
  canBeHalf(): boolean {
    return (HALF_DAY_TYPES as readonly DayType[]).includes(this.dayType);
  }

  /** Lädt die Vorschau nach jeder Änderung neu; eine Bestätigung gilt nur für diese Vorschau. */
  refresh(): void {
    const input = this.input();
    const request = ++this.request;
    this.overwrite = false;
    this.preview.set(null);
    if (!input) {
      this.error.set('Bitte Von und Bis angeben');
      return;
    }
    if (input.to < input.from) {
      this.error.set('Bis muss am oder nach Von liegen');
      return;
    }
    this.error.set(null);
    this.api.absencePreview(input).subscribe({
      next: (p) => {
        if (request === this.request) this.preview.set(p);
      },
      error: (err: unknown) => {
        if (request === this.request)
          this.error.set(apiErrorMessage(err, 'Vorschau konnte nicht geladen werden'));
      },
    });
  }

  canSave(): boolean {
    const p = this.preview();
    return (
      !!p && p.days.length > 0 && (p.conflicts.length === 0 || this.overwrite) && !this.saving()
    );
  }

  save(): void {
    const input = this.input();
    if (!input || !this.canSave()) return;
    this.saving.set(true);
    this.api.saveAbsence({ ...input, overwrite: this.overwrite }).subscribe({
      next: (result) => {
        this.saving.set(false);
        this.saved.emit(result);
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.error.set(apiErrorMessage(err, 'Abwesenheit konnte nicht eingetragen werden'));
      },
    });
  }

  /** z. B. `08:00 – 12:00, 12:30 – läuft · 2,00 h gebucht` */
  describe(c: AbsenceConflict): string {
    const stamps = c.stamps.map(
      (s) => `${s.start} – ${s.end === null ? 'läuft' : formatStampEnd(s.end)}`,
    );
    const booked = c.bookedQuarters ? [`${formatQuarters(c.bookedQuarters)} h gebucht`] : [];
    return [stamps.join(', '), ...booked].filter(Boolean).join(' · ');
  }

  workdays(n: number): string {
    return n === 1 ? '1 Arbeitstag' : `${n} Arbeitstage`;
  }
}
