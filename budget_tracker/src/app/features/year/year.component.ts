import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AccountService } from '../../core/account.service.js';
import { apiErrorMessage } from '../../core/api-error.js';
import { ApiService } from '../../core/api.service.js';
import { downloadBlob } from '../../core/download.js';
import { formatEuro, formatMonthYear, formatPercent } from '../../core/format.js';
import { SettingsService } from '../../core/settings.service.js';
import AccountSelectComponent from '../../shared/account-select.component.js';
import type { YearlyCategory, YearlyReport } from '../../../../shared/api-types';

/** Betrag mit Vorzeichen, z. B. `+35,00 €` (Veränderung zum Vorjahr). */
export function formatChange(cents: number): string {
  return new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: 'EUR',
    signDisplay: 'exceptZero',
  }).format(cents / 100);
}

@Component({
  selector: 'app-year',
  standalone: true,
  imports: [AccountSelectComponent],
  template: `
    <div class="page-header">
      <h2>Jahresübersicht</h2>
      <app-account-select />
      <div class="year-nav">
        <button
          class="btn-icon"
          (click)="changeYear(-1)"
          [disabled]="loading()"
          aria-label="Vorheriges Jahr"
        >
          ‹
        </button>
        <span class="year-label">{{ year() }}</span>
        <button
          class="btn-icon"
          (click)="changeYear(1)"
          [disabled]="loading()"
          aria-label="Nächstes Jahr"
        >
          ›
        </button>
      </div>
    </div>

    <div class="export">
      <button class="btn-secondary" (click)="exportYearly()" [disabled]="exporting()">
        Jahresübersicht als CSV
      </button>
      <button class="btn-secondary" (click)="exportTransactions()" [disabled]="exporting()">
        Buchungen {{ year() }} als CSV
      </button>
    </div>

    @if (error()) {
      <div class="error">{{ error() }}</div>
    }

    @if (loading()) {
      <p class="loading">Lade Daten …</p>
    } @else if (report(); as r) {
      @if (hasData()) {
        <div class="summary-cards">
          <div class="card income">
            <span class="card-label">Einnahmen</span>
            <span class="card-value">{{ formatEuro(r.incomeCents) }}</span>
            <span class="card-previous"
              >Vorjahr {{ formatEuro(r.previous.incomeCents) }} ·
              {{ formatChange(r.incomeCents - r.previous.incomeCents) }}</span
            >
          </div>
          <div class="card expense">
            <span class="card-label">Ausgaben</span>
            <span class="card-value">{{ formatEuro(r.expenseCents) }}</span>
            <span class="card-previous"
              >Vorjahr {{ formatEuro(r.previous.expenseCents) }} ·
              {{ formatChange(r.expenseCents - r.previous.expenseCents) }}</span
            >
          </div>
          <div class="card savings">
            <span class="card-label">Sparen · Sparquote {{ formatPercent(r.savingsRate) }}</span>
            <span class="card-value">{{ formatEuro(r.savingsCents) }}</span>
            <span class="card-previous"
              >Vorjahr {{ formatEuro(r.previous.savingsCents) }} ·
              {{ formatChange(r.savingsCents - r.previous.savingsCents) }}</span
            >
          </div>
          <div class="card balance">
            <span class="card-label">Frei verfügbar</span>
            <span class="card-value">{{ formatEuro(r.balanceCents) }}</span>
            <span class="card-previous"
              >Vorjahr {{ formatEuro(r.previous.balanceCents) }} ·
              {{ formatChange(r.balanceCents - r.previous.balanceCents) }}</span
            >
          </div>
        </div>

        <div class="bt-card table-scroll">
          <h3>Monate</h3>
          <table class="months">
            <thead>
              <tr>
                <th>Monat</th>
                <th class="text-right">Einnahmen</th>
                <th class="text-right">Ausgaben</th>
                <th class="text-right">Sparen</th>
                <th class="text-right">Frei verfügbar</th>
                <th class="text-right">Sparquote</th>
              </tr>
            </thead>
            <tbody>
              @for (m of r.months; track m.month) {
                <tr>
                  <td>{{ monthName(m.month) }}</td>
                  <td class="text-right">{{ formatEuro(m.incomeCents) }}</td>
                  <td class="text-right">{{ formatEuro(m.expenseCents) }}</td>
                  <td class="text-right">{{ formatEuro(m.savingsCents) }}</td>
                  <td class="text-right" [class.negative]="m.balanceCents < 0">
                    {{ formatEuro(m.balanceCents) }}
                  </td>
                  <td class="text-right">{{ formatPercent(m.savingsRate) }}</td>
                </tr>
              }
            </tbody>
            <tfoot>
              <tr class="sum">
                <td>Summe</td>
                <td class="text-right">{{ formatEuro(r.incomeCents) }}</td>
                <td class="text-right">{{ formatEuro(r.expenseCents) }}</td>
                <td class="text-right">{{ formatEuro(r.savingsCents) }}</td>
                <td class="text-right" [class.negative]="r.balanceCents < 0">
                  {{ formatEuro(r.balanceCents) }}
                </td>
                <td class="text-right">{{ formatPercent(r.savingsRate) }}</td>
              </tr>
              <tr class="previous">
                <td>Vorjahr {{ r.year - 1 }}</td>
                <td class="text-right">{{ formatEuro(r.previous.incomeCents) }}</td>
                <td class="text-right">{{ formatEuro(r.previous.expenseCents) }}</td>
                <td class="text-right">{{ formatEuro(r.previous.savingsCents) }}</td>
                <td class="text-right">{{ formatEuro(r.previous.balanceCents) }}</td>
                <td class="text-right">{{ formatPercent(r.previous.savingsRate) }}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div class="bt-card table-scroll">
          <h3>Kategorien</h3>
          <p class="hint">
            Monatsdurchschnitt über {{ r.monthCount }}
            {{ r.monthCount === 1 ? 'Monat' : 'Monate' }} mit Buchungen.
          </p>
          <table class="categories">
            <thead>
              <tr>
                <th>Kategorie</th>
                <th class="text-right">Summe</th>
                <th class="text-right">Ø Monat</th>
                <th class="text-right">Vorjahr</th>
                <th class="text-right">Veränderung</th>
              </tr>
            </thead>
            @for (group of categoryGroups(); track group.label) {
              <tbody>
                <tr class="group">
                  <th colspan="5">{{ group.label }}</th>
                </tr>
                @for (c of group.categories; track c.categoryId) {
                  <tr>
                    <td>
                      <span class="color-dot" [style.background]="c.color"></span>
                      {{ c.name }}
                    </td>
                    <td class="text-right">{{ formatEuro(c.totalCents) }}</td>
                    <td class="text-right">{{ formatEuro(c.averageCents) }}</td>
                    <td class="text-right">{{ formatEuro(c.previousTotalCents) }}</td>
                    <td
                      class="text-right"
                      [class.positive]="changeTrend(c) > 0"
                      [class.negative]="changeTrend(c) < 0"
                    >
                      {{ formatChange(c.totalCents - c.previousTotalCents) }}
                    </td>
                  </tr>
                }
              </tbody>
            }
          </table>
        </div>
      } @else {
        <p class="empty">Keine Buchungen in {{ r.year }} und {{ r.year - 1 }}.</p>
      }
    } @else {
      <p class="empty">Keine Daten verfügbar.</p>
    }
  `,
  styles: `
    .page-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 1rem;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .page-header h2 {
      margin: 0;
    }
    .year-nav {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }
    .year-label {
      font-size: 1.1rem;
      font-weight: 500;
      min-width: 60px;
      text-align: center;
    }
    .btn-icon {
      width: 36px;
      height: 36px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: none;
      border: none;
      border-radius: 50%;
      font-size: 1.4rem;
      line-height: 1;
      cursor: pointer;
      color: var(--bt-text);
    }
    .btn-icon:hover:not(:disabled) {
      background: var(--bt-hover-btn);
    }
    .btn-icon:disabled {
      opacity: 0.4;
      cursor: default;
    }
    .export {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
      margin-bottom: 1rem;
    }
    .btn-secondary {
      height: 36px;
      padding: 0 1rem;
      border: 1px solid var(--bt-border-input);
      border-radius: 8px;
      background: var(--bt-surface);
      color: var(--bt-text);
      font-size: 0.9rem;
      cursor: pointer;
    }
    .btn-secondary:hover:not(:disabled) {
      background: var(--bt-hover-btn);
    }
    .btn-secondary:disabled {
      opacity: 0.5;
      cursor: default;
    }
    .error {
      background: var(--bt-error-bg);
      color: var(--bt-error-text);
      padding: 0.8rem;
      border-radius: 8px;
      margin-bottom: 1rem;
    }

    .summary-cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 1rem;
      margin-bottom: 1rem;
    }
    .card {
      padding: 1rem;
      border-radius: var(--bt-radius);
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }
    .card.income {
      background: var(--bt-card-income-bg);
    }
    .card.expense {
      background: var(--bt-card-expense-bg);
    }
    .card.balance {
      background: var(--bt-card-balance-bg);
    }
    .card.savings {
      background: var(--bt-card-savings-bg);
    }
    .card-label,
    .card-previous {
      font-size: 0.85rem;
      color: var(--bt-text-secondary);
    }
    .card-value {
      font-size: 1.4rem;
      font-weight: 600;
      color: var(--bt-text);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    h3 {
      margin: 0 0 0.75rem;
    }
    .hint {
      margin: -0.25rem 0 0.75rem;
      font-size: 0.85rem;
      color: var(--bt-text-muted);
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    th,
    td {
      padding: 0.5rem 0.8rem;
      text-align: left;
      border-bottom: 1px solid var(--bt-border);
    }
    th {
      font-size: 0.85rem;
      color: var(--bt-text-secondary);
      font-weight: 600;
      white-space: nowrap;
    }
    tr.group th {
      padding-top: 1rem;
      color: var(--bt-text);
    }
    tfoot td {
      font-weight: 600;
    }
    tfoot tr.previous td {
      font-weight: normal;
      color: var(--bt-text-secondary);
    }
    .text-right {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    th.text-right {
      text-align: right;
    }
    .positive {
      color: var(--bt-success-text);
    }
    .negative {
      color: var(--bt-error-text);
    }
    .color-dot {
      display: inline-block;
      width: 12px;
      height: 12px;
      border-radius: 50%;
      margin-right: 0.5rem;
      vertical-align: middle;
    }
    .loading,
    .empty {
      color: var(--bt-text-muted);
      text-align: center;
      padding: 2rem;
    }

    @media (max-width: 600px) {
      .year-nav {
        width: 100%;
        justify-content: space-between;
      }
      .export .btn-secondary {
        flex: 1 1 100%;
      }
      .summary-cards {
        grid-template-columns: 1fr;
        gap: 0.5rem;
      }
      th,
      td {
        padding: 0.5rem 0.6rem;
      }
    }
  `,
})
export default class YearComponent {
  private readonly api = inject(ApiService);
  private readonly accounts = inject(AccountService);

  /** Startjahr: Jahr des Startmonats laut Einstellung (im Januar ggf. das Vorjahr) */
  readonly year = signal(inject(SettingsService).initialYearMonth().year);
  readonly loading = signal(false);
  readonly exporting = signal(false);
  readonly error = signal<string | null>(null);
  readonly report = signal<YearlyReport | null>(null);

  /** Buchungen im Jahr oder Vorjahr (sonst nur ein Hinweis statt leerer Tabellen) */
  readonly hasData = computed(() => {
    const r = this.report();
    return !!r && r.categories.some((c) => c.totalCents !== 0 || c.previousTotalCents !== 0);
  });

  /**
   * Einnahmen, Ausgaben und Sparen getrennt; Kategorien ohne Buchungen in beiden Jahren entfallen.
   */
  readonly categoryGroups = computed(() => {
    const used = (this.report()?.categories ?? []).filter(
      (c) => c.totalCents !== 0 || c.previousTotalCents !== 0,
    );
    const groups: { label: string; categories: YearlyCategory[] }[] = [
      { label: 'Einnahmen', categories: used.filter((c) => c.kind === 'income') },
      { label: 'Ausgaben', categories: used.filter((c) => c.kind === 'expense') },
      { label: 'Sparen & Anlegen', categories: used.filter((c) => c.kind === 'savings') },
    ];
    return groups.filter((g) => g.categories.length > 0);
  });

  readonly formatEuro = formatEuro;
  readonly formatChange = formatChange;
  readonly formatPercent = formatPercent;

  /**
   * Bewertung der Veränderung zum Vorjahr: > 0 = besser (grün), < 0 = schlechter (rot).
   * Einnahmen und Ausgaben: besser für den Saldo; Sparen: mehr gespart ist besser.
   */
  changeTrend(c: YearlyCategory): number {
    const diff = c.totalCents - c.previousTotalCents;
    return c.kind === 'savings' ? -diff : diff;
  }

  constructor() {
    this.load();
    this.accounts.onSelectionChange(() => this.load());
  }

  load() {
    this.loading.set(true);
    this.error.set(null);
    this.api.yearlyReport(this.year(), this.accounts.selectedId()).subscribe({
      next: (data) => {
        this.report.set(data);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.report.set(null);
        this.error.set(apiErrorMessage(err, 'Jahresübersicht konnte nicht geladen werden'));
        this.loading.set(false);
      },
    });
  }

  changeYear(delta: number) {
    this.year.update((y) => y + delta);
    this.load();
  }

  /** `Januar`, `Februar`, … */
  monthName(month: number): string {
    return formatMonthYear(this.year(), month).split(' ')[0]!;
  }

  exportYearly() {
    const year = this.year();
    return this.download(
      () => this.api.yearlyReportCsv(year, this.accounts.selectedId()),
      `haushaltsbuch-jahresuebersicht-${year}.csv`,
    );
  }

  exportTransactions() {
    const year = this.year();
    return this.download(
      () => this.api.transactionsCsv({ year, accountId: this.accounts.selectedId() ?? undefined }),
      `haushaltsbuch-buchungen-${year}.csv`,
    );
  }

  private async download(request: () => ReturnType<ApiService['yearlyReportCsv']>, name: string) {
    this.exporting.set(true);
    this.error.set(null);
    try {
      downloadBlob(await firstValueFrom(request()), name);
    } catch (err: unknown) {
      this.error.set(apiErrorMessage(err, 'CSV-Export fehlgeschlagen'));
    } finally {
      this.exporting.set(false);
    }
  }
}
