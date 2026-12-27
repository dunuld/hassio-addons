import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Alert } from '../../../../shared/api-types';
import { apiErrorMessage } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import { formatDate, formatDateTime, formatPrice } from '../../core/format';

/** Verlauf der gemeldeten Chancen. */
@Component({
  selector: 'app-alerts',
  imports: [RouterLink],
  template: `
    <div class="toolbar">
      <h2>Meldungen</h2>
      <span class="spacer"></span>
      @if (alerts()?.length) {
        <button class="btn danger" type="button" (click)="clear()">Verlauf leeren</button>
      }
    </div>
    <p class="muted">
      Werte, deren Score die Meldeschwelle erreicht hat. Pro Wert wird höchstens einmal innerhalb
      der Sperrfrist gemeldet (Add-on-Konfiguration).
    </p>
    @if (error()) {
      <p class="alert error" role="alert">{{ error() }}</p>
    }
    @if (alerts(); as list) {
      @if (list.length === 0) {
        <div class="app-card"><p class="muted">Noch keine Meldungen.</p></div>
      } @else {
        <div class="app-card table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>Gemeldet</th>
                <th>Wert</th>
                <th class="num">Score</th>
                <th class="num">Kurs</th>
                <th>Signale</th>
              </tr>
            </thead>
            <tbody>
              @for (a of list; track a.id) {
                <tr>
                  <td>
                    {{ formatDateTime(a.createdAt) }}
                    <div class="muted">Börsentag {{ formatDate(a.date) }}</div>
                  </td>
                  <td>
                    <a [routerLink]="['/wert', a.symbol]">{{ a.name }}</a>
                    <div class="muted">{{ a.symbol }}</div>
                  </td>
                  <td class="num">
                    <span class="score good">{{ a.score }}</span>
                  </td>
                  <td class="num">{{ formatPrice(a.price, a.currency) }}</td>
                  <td class="signals">
                    @for (s of a.signals; track s) {
                      <span class="chip bullish">{{ s }}</span>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    }
  `,
  styles: `
    h2 {
      margin: 0;
    }
    .signals {
      white-space: normal;
    }
    a {
      color: var(--app-primary);
    }
  `,
})
export default class AlertsComponent {
  private readonly api = inject(ApiService);
  readonly alerts = signal<Alert[] | null>(null);
  readonly error = signal<string | null>(null);

  readonly formatDate = formatDate;
  readonly formatDateTime = formatDateTime;
  readonly formatPrice = formatPrice;

  constructor() {
    this.api.alerts().subscribe({
      next: (alerts) => this.alerts.set(alerts),
      error: (err: unknown) => this.error.set(apiErrorMessage(err, 'Meldungen nicht ladbar')),
    });
  }

  clear(): void {
    if (!confirm('Alle Meldungen löschen?')) return;
    this.api.clearAlerts().subscribe({
      next: () => this.alerts.set([]),
      error: (err: unknown) => this.error.set(apiErrorMessage(err, 'Löschen fehlgeschlagen')),
    });
  }
}
