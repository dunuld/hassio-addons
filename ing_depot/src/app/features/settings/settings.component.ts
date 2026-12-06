import { Component, inject, signal } from '@angular/core';
import type { InitialMonth } from '../../../../shared/api-types';
import { apiErrorMessage } from '../../core/api-error';
import { SettingsService } from '../../core/settings.service';

/** Einstellungen der App, z. B. der Zeitraum beim Öffnen. */
@Component({
  selector: 'app-settings',
  templateUrl: './settings.component.html',
})
export default class SettingsComponent {
  readonly settings = inject(SettingsService);

  readonly error = signal<string | null>(null);
  readonly saved = signal(false);

  readonly initialMonthOptions: { value: InitialMonth; label: string }[] = [
    { value: 'current', label: 'Aktueller Monat' },
    { value: 'previous', label: 'Letzter Monat' },
  ];

  saveInitialMonth(value: string): void {
    this.error.set(null);
    this.saved.set(false);
    this.settings.save({ initialMonth: value as InitialMonth }).subscribe({
      next: () => this.saved.set(true),
      error: (err: unknown) => this.error.set(apiErrorMessage(err, 'Speichern fehlgeschlagen')),
    });
  }
}
