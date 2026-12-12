import { Injectable, computed, inject, signal } from '@angular/core';
import type { ResolveFn } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { AppSettings, AppSettingsInput } from '../../../shared/api-types';
import { AccountService } from './account.service';
import { ApiService } from './api.service';
import { initialYearMonth, type YearMonth } from './month';

/** Standardwerte, bis die Einstellungen geladen sind oder falls das Laden fehlschlägt. */
export const DEFAULT_SETTINGS: Readonly<AppSettings> = {
  initialMonth: 'current',
  defaultAccountId: null,
};

/**
 * Serverseitig gespeicherte App-Einstellungen (gelten für alle Geräte).
 * Werden einmal geladen und zwischengespeichert; {@link settingsResolver} wartet vor dem Öffnen
 * der Ansichten darauf, damit z. B. die Übersicht nicht erst den falschen Monat oder das falsche
 * Konto lädt. Das Standardkonto wird einmal pro App-Aufruf in die Kontoauswahl übernommen; ein
 * Wechsel danach gilt bis zum Neuladen.
 */
@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly api = inject(ApiService);
  private readonly accounts = inject(AccountService);
  private loading: Promise<AppSettings> | null = null;
  private defaultAccountApplied = false;

  readonly settings = signal<AppSettings>({ ...DEFAULT_SETTINGS });
  readonly initialMonth = computed(() => this.settings().initialMonth);
  readonly defaultAccountId = computed(() => this.settings().defaultAccountId);

  /** Lädt die Einstellungen beim ersten Aufruf; schlägt nie fehl (sonst Standardwerte). */
  load(): Promise<AppSettings> {
    this.loading ??= firstValueFrom(this.api.getSettings()).then(
      (settings) => {
        this.settings.set({ ...DEFAULT_SETTINGS, ...settings });
        if (!this.defaultAccountApplied) {
          this.defaultAccountApplied = true;
          this.applyDefaultAccount();
        }
        return this.settings();
      },
      () => {
        // Beim nächsten Öffnen erneut versuchen; bis dahin gelten die Standardwerte.
        this.loading = null;
        return this.settings();
      },
    );
    return this.loading;
  }

  /** Speichert geänderte Einstellungen; wirft bei Fehlern (z. B. HttpErrorResponse). */
  async update(input: AppSettingsInput): Promise<AppSettings> {
    const settings = await firstValueFrom(this.api.updateSettings(input));
    this.settings.set(settings);
    this.loading = Promise.resolve(settings);
    this.defaultAccountApplied = true;
    // Ein neu gewähltes Standardkonto gleich übernehmen; „kein Standard“ lässt die Auswahl stehen.
    if (input.defaultAccountId !== undefined) this.applyDefaultAccount();
    return settings;
  }

  private applyDefaultAccount(): void {
    const id = this.defaultAccountId();
    if (id !== null) this.accounts.select(id);
  }

  /** Monat, mit dem Übersicht und Transaktionen öffnen (Ende des Standardzeitraums im Verlauf). */
  initialYearMonth(now = new Date()): YearMonth {
    return initialYearMonth(this.initialMonth(), now);
  }
}

/** Route-Resolver: öffnet die Ansicht erst, wenn die Einstellungen geladen sind. */
export const settingsResolver: ResolveFn<AppSettings> = () => inject(SettingsService).load();
