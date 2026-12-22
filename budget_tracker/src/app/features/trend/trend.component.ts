import { Component, computed, signal, inject } from '@angular/core';
import { AccountService } from '../../core/account.service.js';
import { ApiService } from '../../core/api.service.js';
import { formatMonthYear as fmtMonthYear } from '../../core/format.js';
import { addMonths, toIsoMonth } from '../../core/month.js';
import { SettingsService } from '../../core/settings.service.js';
import AccountSelectComponent from '../../shared/account-select.component.js';
import ChartComponent from '../../shared/chart.component.js';
import type { TooltipItem } from 'chart.js';
import type { TrendMonth, TrendReport } from '../../../../shared/api-types';

@Component({
  selector: 'app-trend',
  standalone: true,
  imports: [ChartComponent, AccountSelectComponent],
  template: `
    <h2>Verlauf</h2>
    <div class="range-selector">
      <app-account-select />
      <label>
        Von
        <input type="month" [value]="fromMonth()" (change)="onFromChange($event)" />
      </label>
      <label>
        Bis
        <input type="month" [value]="toMonth()" (change)="onToChange($event)" />
      </label>
      <button class="btn-primary" (click)="load()" [disabled]="loading()">Anzeigen</button>
    </div>

    @if (loading()) {
      <p class="loading">Lade Daten …</p>
    } @else if (report()) {
      @if (chartDatasets().length > 0) {
        <div class="chart-section bt-card">
          <app-chart
            [type]="'bar'"
            [labels]="report()!.months.map((m) => formatMonthLabel(m.month))"
            [datasets]="chartDatasets()"
            [options]="chartOptions()"
          />
        </div>
      }

      <div class="trend-table bt-card table-scroll">
        <table>
          <thead>
            <tr>
              <th>Kategorie</th>
              @for (month of report()!.months; track month.month) {
                <th class="text-right">{{ formatMonthLabel(month.month) }}</th>
              }
            </tr>
          </thead>
          <tbody>
            @for (cat of expenseCategories(); track cat.id) {
              <tr>
                <td>
                  <span class="color-dot" [style.background]="cat.color"></span>
                  {{ cat.name }}
                </td>
                @for (month of report()!.months; track month.month) {
                  <td class="text-right">{{ formatMonthCategoryTotal(month, cat.id) }}</td>
                }
              </tr>
            }
            @if (savingsCategories().length > 0) {
              <tr class="group">
                <th [attr.colspan]="report()!.months.length + 1">Sparen &amp; Anlegen</th>
              </tr>
              @for (cat of savingsCategories(); track cat.id) {
                <tr class="savings">
                  <td>
                    <span class="color-dot" [style.background]="cat.color"></span>
                    {{ cat.name }}
                  </td>
                  @for (month of report()!.months; track month.month) {
                    <td class="text-right">{{ formatMonthCategoryTotal(month, cat.id) }}</td>
                  }
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
    } @else {
      <p class="empty">Wählen Sie einen Zeitraum aus.</p>
    }
  `,
  styles: `
    .range-selector {
      display: flex;
      align-items: center;
      gap: 1rem;
      margin-bottom: 1.5rem;
      flex-wrap: wrap;
    }
    .range-selector label {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.9rem;
    }
    .range-selector input {
      height: 36px;
      padding: 0 0.5rem;
      border: 1px solid var(--bt-border-input);
      border-radius: 8px;
      font-size: 0.9rem;
      color: var(--bt-text);
      background: var(--bt-surface);
    }
    .btn-primary {
      background: var(--bt-primary);
      color: var(--bt-text-on-primary);
      border: none;
      border-radius: 8px;
      height: 36px;
      padding: 0 1rem;
      font-weight: 500;
      cursor: pointer;
      font-size: 0.9rem;
    }
    .btn-primary:disabled {
      opacity: 0.5;
      cursor: default;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      min-width: 600px;
    }
    th,
    td {
      padding: 0.6rem 0.8rem;
      text-align: left;
      border-bottom: 1px solid var(--bt-border);
    }
    th {
      font-size: 0.85rem;
      color: var(--bt-text-secondary);
      font-weight: 600;
      white-space: nowrap;
    }
    .text-right {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    tr.group th {
      padding-top: 1rem;
      color: var(--bt-text);
    }
    td:first-child,
    th:first-child {
      position: sticky;
      left: 0;
      background: var(--bt-surface);
      white-space: nowrap;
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
      .range-selector {
        gap: 0.5rem;
      }
      .range-selector label {
        flex: 1 1 140px;
      }
      .range-selector input {
        flex: 1;
        min-width: 0;
      }
      .btn-primary {
        flex: 1 1 100%;
      }
      th,
      td {
        padding: 0.5rem 0.6rem;
      }
    }
  `,
})
export default class TrendComponent {
  private readonly api = inject(ApiService);
  private readonly accounts = inject(AccountService);
  private readonly settings = inject(SettingsService);

  readonly fromMonth = signal(this.defaultFrom());
  readonly toMonth = signal(this.defaultTo());
  readonly loading = signal(false);
  readonly report = signal<TrendReport | null>(null);

  readonly expenseCategories = computed(() => {
    const r = this.report();
    if (!r) return [];
    return r.categories.filter((c) => c.kind === 'expense');
  });

  /** Kategorien vom Typ „Sparen“: eigene Reihe neben den Ausgaben */
  readonly savingsCategories = computed(() => {
    const r = this.report();
    if (!r) return [];
    return r.categories.filter((c) => c.kind === 'savings');
  });

  /** Je Monat ein Balken für die Ausgaben und – falls vorhanden – einer für das Sparen. */
  readonly chartDatasets = computed(() => {
    const months = this.report()?.months ?? [];
    if (months.length === 0) return [];

    const series = (cats: TrendReport['categories'], stack: string) =>
      cats.map((cat) => ({
        label: cat.name,
        data: months.map((m) => {
          const total = m.totals.find((t) => t.categoryId === cat.id);
          return total ? Math.abs(total.totalCents) : 0;
        }),
        backgroundColor: cat.color,
        stack,
      }));
    return [
      ...series(this.expenseCategories(), 'Ausgaben'),
      // Sparkategorien ohne Buchungen im Zeitraum würden nur einen leeren Balken belegen
      ...series(this.savingsCategories(), 'Sparen').filter((d) => d.data.some((v) => v !== 0)),
    ];
  });

  readonly chartOptions = computed(() => ({
    scales: {
      x: { stacked: true },
      y: { stacked: true, ticks: { callback: (value: number) => this.formatEuroTick(value) } },
    },
    plugins: {
      legend: { display: true, position: 'bottom' as const },
      tooltip: { callbacks: { label: (ctx: TooltipItem<'bar'>) => this.formatTooltip(ctx) } },
    },
  }));

  constructor() {
    this.load();
    this.accounts.onSelectionChange(() => this.load());
  }

  load() {
    const from = this.fromMonth();
    const to = this.toMonth();
    if (!from || !to) return;
    this.loading.set(true);
    this.api.trendReport(from, to, this.accounts.selectedId()).subscribe({
      next: (data) => {
        this.report.set(data);
        this.loading.set(false);
      },
      error: () => {
        this.report.set(null);
        this.loading.set(false);
      },
    });
  }

  onFromChange(event: Event) {
    this.fromMonth.set((event.target as HTMLInputElement).value);
  }

  onToChange(event: Event) {
    this.toMonth.set((event.target as HTMLInputElement).value);
  }

  formatMonthLabel(monthStr: string): string {
    const [y, m] = monthStr.split('-').map(Number);
    return fmtMonthYear(y, m);
  }

  formatMonthCategoryTotal(month: TrendMonth, categoryId: number): string {
    const total = month.totals.find((t) => t.categoryId === categoryId);
    if (!total || total.totalCents === 0) return '—';
    return this.formatEuro(total.totalCents);
  }

  formatEuro(cents: number): string {
    return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(
      cents / 100,
    );
  }

  formatEuroTick(value: number): string {
    if (value === 0) return '0 €';
    if (value >= 100000) return `${(value / 100000).toFixed(1)}k €`;
    return `${(value / 100).toFixed(0)} €`;
  }

  formatTooltip(context: TooltipItem<'bar'>): string {
    const value = context.parsed.y ?? 0;
    return `${context.dataset.label}: ${this.formatEuro(value)}`;
  }

  /** Standard: 6 Monate bis einschließlich {@link defaultTo}. */
  private defaultFrom(): string {
    return toIsoMonth(addMonths(this.settings.initialYearMonth(), -5));
  }

  /** Standard-Ende des Zeitraums: aktueller oder letzter Monat laut Einstellung. */
  private defaultTo(): string {
    return toIsoMonth(this.settings.initialYearMonth());
  }
}
