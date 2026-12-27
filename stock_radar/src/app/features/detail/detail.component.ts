import { Component, inject, input, signal, effect } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { SymbolDetail } from '../../../../shared/api-types';
import { apiErrorMessage } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import {
  RATING_LABELS,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPct,
  formatPrice,
  trendClass,
} from '../../core/format';
import { PriceChartComponent } from '../../shared/price-chart.component';

/** Detailansicht eines Werts: Score, Signale mit Erklärung, Kennzahlen und Kursverlauf. */
@Component({
  selector: 'app-detail',
  imports: [RouterLink, PriceChartComponent],
  templateUrl: './detail.component.html',
  styleUrl: './detail.component.css',
})
export default class DetailComponent {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  /** Routenparameter `:symbol` */
  readonly symbol = input.required<string>();
  readonly detail = signal<SymbolDetail | null>(null);
  readonly error = signal<string | null>(null);

  readonly ratingLabels = RATING_LABELS;
  readonly formatPrice = formatPrice;
  readonly formatPct = formatPct;
  readonly formatNumber = formatNumber;
  readonly formatDate = formatDate;
  readonly formatDateTime = formatDateTime;
  readonly trendClass = trendClass;

  constructor() {
    effect(() => {
      const symbol = this.symbol();
      this.detail.set(null);
      this.error.set(null);
      this.api.detail(symbol).subscribe({
        next: (detail) => this.detail.set(detail),
        error: (err: unknown) => this.error.set(apiErrorMessage(err, 'Wert nicht ladbar')),
      });
    });
  }

  remove(): void {
    const symbol = this.symbol();
    if (!confirm(`${symbol} aus der Watchlist entfernen?`)) return;
    this.api.removeSymbol(symbol).subscribe({
      next: () => void this.router.navigate(['/']),
      error: (err: unknown) => this.error.set(apiErrorMessage(err, 'Entfernen fehlgeschlagen')),
    });
  }
}
