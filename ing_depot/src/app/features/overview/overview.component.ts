import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { concat, type Observable } from 'rxjs';
import type {
  CostSource,
  IrrFigure,
  Overview,
  Position,
  PriceUpdateStatus,
  SecurityUpdate,
  ValueHistory,
  ValueHistoryRange,
} from '../../../../shared/api-types';
import { apiErrorMessage } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import { DepotSelectionService } from '../../core/depot-selection.service';
import { SettingsService, yearOptions } from '../../core/settings.service';
import { DepotSelectComponent } from '../../shared/depot-select.component';
import { ValueChartComponent } from './value-chart.component';
import {
  MONTHS,
  formatDate,
  formatEuro,
  formatPercent,
  formatPrice,
  formatQuantity,
  formatSignedEuro,
  parseNumber,
  signClass,
} from '../../core/format';

const SOURCE_LABEL = {
  document: 'aus Dokument',
  manual: 'manuell',
  ha: 'Home Assistant',
  yahoo: 'Yahoo Finance',
} as const;

const COST_SOURCE_LABEL: Record<CostSource, string> = {
  transactions: 'aus Abrechnungen',
  start: 'Kurswert Startpunkt',
  manual: 'manuell',
};

const COST_SOURCE_TITLE: Record<CostSource, string> = {
  transactions: 'Einstandswert aus den Kaufabrechnungen bzw. dem erfassten Startbestand',
  start:
    'Kurswert laut Depotauszug am Startpunkt – Depotauszüge enthalten keine Einstandskurse. ' +
    'Unter „Kurs“ lässt sich der Einstandskurs aus der ING-App eintragen.',
  manual: 'Für die Stücke aus dem Startpunkt eingetragener Einstandskurs',
};

/** Einstandskurs für die Eingabe, z. B. `123,45` */
const COST_INPUT = new Intl.NumberFormat('de-DE', {
  maximumFractionDigits: 6,
  useGrouping: false,
});

const TIME = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' });

/** Jahresübersicht: Kennzahlen, Monatsverlauf und Positionen. */
@Component({
  selector: 'app-overview',
  imports: [FormsModule, RouterLink, DepotSelectComponent, ValueChartComponent],
  templateUrl: './overview.component.html',
  styleUrl: './overview.component.css',
})
export default class OverviewComponent {
  private readonly api = inject(ApiService);
  private readonly selection = inject(DepotSelectionService);
  private readonly settings = inject(SettingsService);

  readonly overview = signal<Overview | null>(null);
  readonly error = signal<string | null>(null);
  /** ISIN der Position, deren Kurs gerade bearbeitet wird */
  readonly editing = signal<string | null>(null);
  readonly editError = signal<string | null>(null);
  readonly priceStatus = signal<PriceUpdateStatus | null>(null);
  readonly refreshing = signal(false);
  /** Verlauf des Depotwerts (Chart unter dem Monatsverlauf) */
  readonly history = signal<ValueHistory | null>(null);
  readonly historyRange = signal<ValueHistoryRange>('year');
  readonly historyError = signal<string | null>(null);
  /** Investiertes Kapital als zweite Linie im Verlauf */
  readonly showCost = signal(true);
  priceInput = '';
  entityInput = '';
  symbolInput = '';
  onlineInput = true;
  costInput = '';

  readonly irrTitle =
    'Rendite unter Berücksichtigung, wann wie viel Geld angelegt war – mit Dividenden und ' +
    'Verkäufen, nach Gebühren und Steuern';

  readonly months = MONTHS;
  readonly euro = formatEuro;
  readonly signedEuro = formatSignedEuro;
  readonly percent = formatPercent;
  readonly price = formatPrice;
  readonly quantity = formatQuantity;
  readonly date = formatDate;
  readonly sign = signClass;

  /** Höchster Monatswert – Maßstab für die Balken */
  readonly monthlyMax = computed(() =>
    Math.max(
      1,
      ...(this.overview()?.monthly ?? []).flatMap((m) => [m.investedCents, m.dividendsNetCents]),
    ),
  );
  readonly hasMonthlyData = computed(() =>
    (this.overview()?.monthly ?? []).some((m) => m.investedCents > 0 || m.dividendsNetCents > 0),
  );
  /** Startpunkt im gewählten Jahr: Datum, ab dem gerechnet wird; sonst `null` (ab 01.01.) */
  private readonly fromStart = computed(() => {
    const o = this.overview();
    return o && !o.periodStart.endsWith('-01-01') ? formatDate(o.periodStart) : null;
  });
  readonly periodLabel = computed(() =>
    this.fromStart() ? `seit ${this.fromStart()}` : String(this.overview()?.year ?? ''),
  );
  readonly sinceLabel = computed(() => `seit ${this.fromStart() ?? '01.01.'}`);
  readonly sinceHeader = computed(() => `Seit ${this.fromStart() ?? '01.01.'}`);

  /** Einstand mindestens einer Position ist noch der Kurswert des Startpunkts */
  readonly startCostOpen = computed(
    () => this.overview()?.positions.some((p) => p.costSource === 'start') ?? false,
  );

  readonly isEmpty = computed(() => {
    const o = this.overview();
    return !!o && o.positions.length === 0 && o.years.length === 1 && o.investedGrossCents === 0;
  });

  /** Bezugsmonat (1–12), falls er im angezeigten Jahr liegt – wird im Monatsverlauf markiert */
  readonly referenceMonth = computed(() => {
    const reference = this.settings.reference();
    return reference && reference.year === this.overview()?.year ? reference.month : null;
  });

  /** Jahre zur Auswahl, inkl. des angezeigten (z. B. Vorjahr ohne Daten) */
  readonly years = computed(() => {
    const data = this.overview();
    return data ? yearOptions(data.years, data.year) : [];
  });

  constructor() {
    this.loadPriceStatus();
    // Laden, sobald die Einstellungen da sind (Jahr des Bezugsmonats, ohne Sprung vom laufenden
    // Jahr) – und neu laden, sobald ein anderes Depot gewählt wird
    effect(() => {
      this.selection.selected();
      if (!this.settings.settings()) return;
      untracked(() => this.load(this.overview()?.year ?? this.settings.initialYear()));
    });
  }

  loadPriceStatus(): void {
    this.api.priceStatus().subscribe({
      next: (status) => this.priceStatus.set(status),
      // Ohne Status fehlt nur die Statuszeile – kein Grund für eine Fehlermeldung
      error: () => this.priceStatus.set(null),
    });
  }

  /** Beschreibung des Zeitplans für die Statuszeile */
  scheduleLabel(status: PriceUpdateStatus): string {
    if (status.mode === 'daily') return 'täglich nach Börsenschluss';
    if (status.mode === 'intraday') {
      return `alle ${status.intervalMinutes} Minuten während der Handelszeit`;
    }
    return 'nur auf Abruf';
  }

  lastRunLabel(status: PriceUpdateStatus): string {
    return status.lastRunAt
      ? `zuletzt ${TIME.format(new Date(status.lastRunAt))} Uhr`
      : 'noch nicht abgerufen';
  }

  refreshPrices(): void {
    this.refreshing.set(true);
    this.api.refreshPrices().subscribe({
      next: (status) => {
        this.refreshing.set(false);
        this.priceStatus.set(status);
        this.load(this.overview()?.year);
      },
      error: (err: unknown) => {
        this.refreshing.set(false);
        this.error.set(apiErrorMessage(err, 'Die Kurse konnten nicht abgerufen werden'));
      },
    });
  }

  load(year?: number): void {
    this.api.overview(year, this.selection.selected()).subscribe({
      next: (overview) => {
        this.overview.set(overview);
        this.error.set(null);
        this.loadHistory();
      },
      error: (err: unknown) =>
        this.error.set(apiErrorMessage(err, 'Die Übersicht konnte nicht geladen werden')),
    });
  }

  /** Lädt den Verlauf für das angezeigte Jahr bzw. die gesamte Historie. */
  loadHistory(): void {
    const range = this.historyRange();
    this.api.valueHistory(range, this.overview()?.year, this.selection.selected()).subscribe({
      next: (history) => {
        this.history.set(history);
        this.historyError.set(null);
      },
      error: (err: unknown) => {
        this.history.set(null);
        this.historyError.set(apiErrorMessage(err, 'Der Verlauf konnte nicht geladen werden'));
      },
    });
  }

  selectHistoryRange(value: string): void {
    this.historyRange.set(value === 'all' ? 'all' : 'year');
    this.loadHistory();
  }

  selectYear(value: string): void {
    this.load(Number(value));
  }

  /** Zeitraum des Zinsfußes im gewählten Jahr, bei „–“ samt Grund */
  irrYearLabel(irr: IrrFigure): string {
    return irr.pct === null ? `${this.periodLabel()}: ${irr.reason}` : this.periodLabel();
  }

  /** Zinsfuß seit Beginn; der Grund für „–“ steht nur da, wenn er oben noch nicht steht */
  irrTotalLabel(irr: IrrFigure): string {
    const label = `Gesamt: ${formatPercent(irr.pct)}`;
    if (irr.pct === null) {
      return irr.reason === this.overview()?.irr.year.reason ? label : `${label} (${irr.reason})`;
    }
    const since = `seit ${formatDate(irr.from!)}`;
    return irr.annualized
      ? `${label} pro Jahr ${since}`
      : `${label} ${since}, nicht aufs Jahr hochgerechnet`;
  }

  barHeight(cents: number): number {
    return Math.max(0, Math.round((cents / this.monthlyMax()) * 100));
  }

  sourceLabel(position: Position): string {
    return position.priceSource ? SOURCE_LABEL[position.priceSource] : '';
  }

  /** Tooltip am Kursdatum; bei veraltetem Kurs mit möglicher Ursache */
  priceDateTitle(position: Position): string {
    if (!position.priceStale) return '';
    const age = `Der Kurs ist ${position.priceAgeDays} Börsentage alt und vermutlich veraltet.`;
    const symbol = position.priceSymbol ?? position.resolvedSymbol;
    let cause: string;
    if (!position.onlinePrices) {
      cause = 'Der Online-Abruf ist für dieses Wertpapier abgeschaltet.';
    } else if (!symbol) {
      cause = 'Zu diesem Wertpapier wurde kein Yahoo-Kürzel gefunden.';
    } else if (symbol.toUpperCase().endsWith('.SG')) {
      cause = `Das Kürzel ${symbol} (Börse Stuttgart) liefert oft keine aktuellen Kurse.`;
    } else {
      cause = `Yahoo Finance liefert zum Kürzel ${symbol} keinen aktuellen Kurs.`;
    }
    return `${age} ${cause} Unter „Kurs“ lässt sich ein Kürzel oder der aktuelle Kurs eintragen.`;
  }

  /** Tooltip zum Hinweis „Kürzel prüfen“ */
  priceCheckTitle(position: Position): string {
    const check = position.priceCheck;
    if (!check) return '';
    const symbol = position.priceSymbol ?? position.resolvedSymbol;
    return (
      `Online-Kurs am ${formatDate(check.date)}: ${formatPrice(check.onlinePrice)}, laut ` +
      `Depotauszug ${formatPrice(check.documentPrice)} (${formatPercent(check.deviationPct)}). ` +
      `${symbol ? `Das Kürzel ${symbol}` : 'Das Kürzel'} passt vermutlich nicht – unter „Kurs“ ` +
      'ein anderes eintragen.'
    );
  }

  costSourceLabel(position: Position): string {
    return COST_SOURCE_LABEL[position.costSource];
  }

  costSourceTitle(position: Position): string {
    return COST_SOURCE_TITLE[position.costSource];
  }

  edit(position: Position): void {
    this.editing.set(position.isin);
    this.editError.set(null);
    this.priceInput = '';
    this.entityInput = position.priceEntity ?? '';
    this.symbolInput = position.priceSymbol ?? '';
    this.onlineInput = position.onlinePrices;
    this.costInput = position.costPrice === null ? '' : COST_INPUT.format(position.costPrice);
  }

  cancelEdit(): void {
    this.editing.set(null);
  }

  save(position: Position): void {
    const price = parseNumber(this.priceInput);
    if (this.priceInput.trim() && (price === null || price <= 0)) {
      this.editError.set('Bitte einen gültigen Kurs eingeben, z. B. 123,45.');
      return;
    }
    const costPrice = parseNumber(this.costInput);
    if (this.costInput.trim() && (costPrice === null || costPrice <= 0)) {
      this.editError.set('Bitte einen gültigen Einstandskurs eingeben, z. B. 98,76.');
      return;
    }
    const entity = this.entityInput.trim() || null;
    const symbol = this.symbolInput.trim() || null;
    const update: SecurityUpdate = {};
    if (entity !== position.priceEntity) update.priceEntity = entity;
    if (symbol !== position.priceSymbol) update.priceSymbol = symbol;
    if (this.onlineInput !== position.onlinePrices) update.onlinePrices = this.onlineInput;
    // Nacheinander speichern; ein Fehler bricht ab und bleibt im Formular sichtbar
    const requests: Observable<void>[] = [];
    if (Object.keys(update).length > 0) {
      requests.push(this.api.updateSecurity(position.isin, update));
    }
    if (price !== null) requests.push(this.api.addPrice(position.isin, { price }));
    if (position.startDepotId !== null && costPrice !== position.costPrice) {
      requests.push(
        this.api.setCostPrice(position.startDepotId, position.isin, { price: costPrice }),
      );
    }
    concat(...requests).subscribe({
      error: (err: unknown) => this.editError.set(apiErrorMessage(err, 'Speichern fehlgeschlagen')),
      complete: () => {
        this.editing.set(null);
        this.load(this.overview()?.year);
      },
    });
  }
}
