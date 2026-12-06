import { Injectable, inject, signal } from '@angular/core';
import { type Observable, tap } from 'rxjs';
import type { InitialMonth, Settings, SettingsUpdate } from '../../../shared/api-types';
import { apiErrorMessage } from './api-error';
import { ApiService } from './api.service';

/** Jahr und Monat (1–12) */
export interface YearMonth {
  year: number;
  month: number;
}

export const DEFAULT_SETTINGS: Settings = { initialMonth: 'current' };

/**
 * Bezugsmonat beim Öffnen: der Monat von `today` oder – bei `previous` – der Vormonat. Gerechnet
 * über einen fortlaufenden Monatsindex, damit der Jahreswechsel (Januar → Dezember) stimmt.
 */
export function referenceMonth(initialMonth: InitialMonth, today: Date): YearMonth {
  const index = today.getFullYear() * 12 + today.getMonth() - (initialMonth === 'previous' ? 1 : 0);
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** Auswahl der Jahre – ergänzt das angezeigte Jahr, falls es (noch) keine Daten hat. */
export function yearOptions(years: number[], year: number): number[] {
  return years.includes(year) ? years : [...years, year].sort((a, b) => b - a);
}

/** Einstellungen der App (serverseitig gespeichert) – einmal geladen, seitenübergreifend. */
@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly api = inject(ApiService);

  /** `null`, solange die Einstellungen noch nicht geladen sind */
  readonly settings = signal<Settings | null>(null);
  readonly error = signal<string | null>(null);

  /**
   * Bezugsmonat beim Öffnen von Übersicht und Dividenden; `null`, solange die Einstellungen
   * laden – die Seiten warten darauf, damit sie nicht erst das laufende Jahr zeigen und springen.
   */
  reference(): YearMonth | null {
    // Bewusst kein `computed`: bleibt die App über ein Monatsende offen, zählt das neue Datum
    const settings = this.settings();
    return settings ? referenceMonth(settings.initialMonth, new Date()) : null;
  }

  constructor() {
    this.api.settings().subscribe({
      next: (settings) => {
        this.settings.set(settings);
        this.error.set(null);
      },
      error: (err: unknown) => {
        // Ohne Einstellungen gilt der Standard – die Seiten sollen trotzdem laden
        this.settings.set(DEFAULT_SETTINGS);
        this.error.set(apiErrorMessage(err, 'Die Einstellungen konnten nicht geladen werden'));
      },
    });
  }

  /**
   * Jahr, mit dem eine jahresbasierte Seite öffnet. Beim aktuellen Monat entscheidet wie bisher
   * der Server (`undefined` = laufendes Jahr), sonst gilt das Jahr des Bezugsmonats.
   */
  initialYear(): number | undefined {
    return this.settings()?.initialMonth === 'previous' ? this.reference()?.year : undefined;
  }

  save(update: SettingsUpdate): Observable<Settings> {
    return this.api.updateSettings(update).pipe(
      tap((settings) => {
        this.settings.set(settings);
        this.error.set(null);
      }),
    );
  }
}
