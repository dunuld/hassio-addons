import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import type { ScanStatus, SearchResult, WatchlistEntry } from '../../../../shared/api-types';
import { apiErrorMessage } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import {
  RATING_LABELS,
  formatDateTime,
  formatNumber,
  formatPct,
  formatPrice,
  trendClass,
} from '../../core/format';

/** Abstand der Statusabfragen, während eine Prüfung läuft */
export const POLL_MS = 3000;

/** Startseite: Watchlist nach Chancen-Score sortiert, Werte suchen und hinzufügen. */
@Component({
  selector: 'app-radar',
  imports: [FormsModule],
  templateUrl: './radar.component.html',
  styleUrl: './radar.component.css',
})
export default class RadarComponent {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  readonly entries = signal<WatchlistEntry[] | null>(null);
  readonly status = signal<ScanStatus | null>(null);
  readonly error = signal<string | null>(null);
  readonly message = signal<string | null>(null);
  readonly query = signal('');
  readonly results = signal<SearchResult[] | null>(null);
  readonly busy = signal(false);

  readonly opportunities = computed(() => {
    const min = this.status()?.minScore ?? 70;
    return (this.entries() ?? []).filter((e) => (e.analysis?.score ?? 0) >= min).length;
  });

  readonly ratingLabels = RATING_LABELS;
  readonly formatPrice = formatPrice;
  readonly formatPct = formatPct;
  readonly formatNumber = formatNumber;
  readonly formatDateTime = formatDateTime;
  readonly trendClass = trendClass;

  private pollTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.load();
    inject(DestroyRef).onDestroy(() => this.stopPolling());
  }

  load(): void {
    this.api.watchlist().subscribe({
      next: (entries) => this.entries.set(entries),
      error: (err: unknown) => this.error.set(apiErrorMessage(err, 'Watchlist nicht ladbar')),
    });
    this.loadStatus();
  }

  private loadStatus(): void {
    this.api.status().subscribe({
      next: (status) => this.applyStatus(status),
      error: () => this.stopPolling(),
    });
  }

  private applyStatus(status: ScanStatus): void {
    const wasRunning = this.status()?.running ?? false;
    this.status.set(status);
    this.stopPolling();
    if (status.running) {
      this.pollTimer = setTimeout(() => this.loadStatus(), POLL_MS);
    } else if (wasRunning) {
      // Prüfung beendet: neue Ergebnisse laden
      this.api.watchlist().subscribe((entries) => this.entries.set(entries));
    }
  }

  private stopPolling(): void {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
  }

  scanNow(): void {
    this.error.set(null);
    this.api.scan().subscribe({
      next: (status) => this.applyStatus(status),
      error: (err: unknown) => this.error.set(apiErrorMessage(err, 'Prüfung nicht gestartet')),
    });
  }

  search(): void {
    const q = this.query().trim();
    if (!q) return;
    this.busy.set(true);
    this.error.set(null);
    this.api.search(q).subscribe({
      next: (results) => {
        this.results.set(results);
        this.busy.set(false);
      },
      error: (err: unknown) => {
        this.error.set(apiErrorMessage(err, 'Suche fehlgeschlagen'));
        this.busy.set(false);
      },
    });
  }

  /** Übernimmt die Eingabe als Liste von Kürzeln (getrennt durch Komma, Semikolon oder Leerzeichen). */
  addTyped(): void {
    const symbols = this.query()
      .split(/[\s,;]+/)
      .filter(Boolean);
    if (symbols.length) this.add(symbols);
  }

  add(symbols: string[]): void {
    this.busy.set(true);
    this.error.set(null);
    this.message.set(null);
    this.api.addSymbols(symbols).subscribe({
      next: (res) => {
        this.busy.set(false);
        const parts: string[] = [];
        if (res.added.length) {
          parts.push(`Hinzugefügt: ${res.added.map((e) => e.symbol).join(', ')}.`);
          this.query.set('');
          this.results.set(null);
        }
        if (res.rejected.length) {
          parts.push(
            `Nicht übernommen: ${res.rejected.map((r) => `${r.symbol} (${r.reason})`).join(', ')}.`,
          );
        }
        this.message.set(parts.join(' '));
        this.load();
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.error.set(apiErrorMessage(err, 'Hinzufügen fehlgeschlagen'));
      },
    });
  }

  isWatched(symbol: string): boolean {
    return (this.entries() ?? []).some((e) => e.symbol === symbol);
  }

  open(entry: WatchlistEntry): void {
    void this.router.navigate(['/wert', entry.symbol]);
  }

  topSignals(entry: WatchlistEntry) {
    return (entry.analysis?.signals ?? []).slice(0, 3);
  }
}
