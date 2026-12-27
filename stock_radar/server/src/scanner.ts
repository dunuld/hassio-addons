import type { AddSymbolsResponse, Alert, ScanStatus } from '../../shared/api-types.js';
import { analyze } from './analysis/analyzer.js';
import { normalizeSymbol, SYMBOL_PATTERN, type History, type YahooClient } from './market/yahoo.js';
import type { RadarStore } from './store.js';

export interface ScannerOptions {
  intervalMinutes: number;
  minScore: number;
  cooldownDays: number;
  /** Wird für jede neue Meldung aufgerufen */
  onAlert?: (alert: Alert) => Promise<void> | void;
  /** Wird nach jedem Lauf aufgerufen (z. B. Sensor aktualisieren) */
  onScanned?: () => Promise<void> | void;
  /** Pause zwischen zwei Abrufen, um Yahoo nicht zu überlasten */
  delayMs?: number;
  notifications?: boolean;
  log?: (message: string) => void;
  now?: () => Date;
}

export interface ScanResult {
  analysed: number;
  failed: number;
  alerts: Alert[];
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Ruft regelmäßig die Kurse der Watchlist ab, bewertet sie und meldet neue Chancen. */
export class Scanner {
  private timer: NodeJS.Timeout | null = null;
  private current: Promise<ScanResult> | null = null;
  private lastRunAt: Date | null = null;
  private nextRunAt: Date | null = null;
  private lastError: string | null = null;
  private readonly log: (message: string) => void;
  private readonly now: () => Date;

  constructor(
    private readonly store: RadarStore,
    private readonly yahoo: YahooClient,
    private readonly options: ScannerOptions,
  ) {
    this.log = options.log ?? ((message) => console.log(message));
    this.now = options.now ?? (() => new Date());
  }

  /** Startet den ersten Lauf sofort und danach im eingestellten Abstand. */
  start(): void {
    this.stop();
    const interval = this.options.intervalMinutes * 60_000;
    const tick = (): void => {
      this.nextRunAt = new Date(this.now().getTime() + interval);
      void this.scan();
    };
    tick();
    this.timer = setInterval(tick, interval);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.nextRunAt = null;
  }

  status(): ScanStatus {
    return {
      running: this.current !== null,
      lastRunAt: this.lastRunAt?.toISOString() ?? null,
      nextRunAt: this.nextRunAt?.toISOString() ?? null,
      lastError: this.lastError,
      intervalMinutes: this.options.intervalMinutes,
      minScore: this.options.minScore,
      notifications: this.options.notifications ?? false,
      symbols: this.store.symbols().length,
    };
  }

  /** Prüft alle Kürzel (oder nur die angegebenen). Läuft bereits ein Lauf, wird er geteilt. */
  scan(symbols?: string[]): Promise<ScanResult> {
    if (this.current && !symbols) return this.current;
    const run = this.run(symbols ?? this.store.symbols()).finally(() => {
      if (this.current === run) this.current = null;
    });
    if (!symbols) this.current = run;
    return run;
  }

  private async run(symbols: string[]): Promise<ScanResult> {
    const result: ScanResult = { analysed: 0, failed: 0, alerts: [] };
    for (const [index, symbol] of symbols.entries()) {
      if (index > 0 && this.options.delayMs) await sleep(this.options.delayMs);
      try {
        const alert = await this.analyseSymbol(symbol);
        result.analysed++;
        if (alert) result.alerts.push(alert);
      } catch (error) {
        result.failed++;
        const message = error instanceof Error ? error.message : String(error);
        this.store.saveAnalysis(symbol, null, null, message);
        this.log(`${symbol}: ${message}`);
      }
    }
    this.lastRunAt = this.now();
    this.lastError =
      result.failed > 0 ? `${result.failed} von ${symbols.length} Abrufen fehlgeschlagen` : null;
    if (symbols.length) {
      this.log(
        `Prüfung abgeschlossen: ${result.analysed} Werte bewertet, ${result.failed} Fehler, ` +
          `${result.alerts.length} neue Chance(n).`,
      );
    }
    try {
      await this.options.onScanned?.();
    } catch (error) {
      this.log(`Nachbearbeitung fehlgeschlagen: ${String(error)}`);
    }
    return result;
  }

  /**
   * Nimmt Kürzel in die Watchlist auf: prüft sie bei Yahoo Finance und bewertet sie sofort.
   * Unbekannte, doppelte und ungültige Kürzel werden mit Grund zurückgewiesen.
   */
  async addSymbols(input: string[], maxSymbols: number): Promise<AddSymbolsResponse> {
    const response: AddSymbolsResponse = { added: [], rejected: [] };
    const seen = new Set<string>();
    for (const raw of input) {
      const symbol = normalizeSymbol(raw);
      if (!symbol || seen.has(symbol)) continue;
      seen.add(symbol);
      const reject = (reason: string): void => void response.rejected.push({ symbol, reason });
      if (!SYMBOL_PATTERN.test(symbol)) {
        reject('Ungültiges Kürzel');
        continue;
      }
      if (this.store.has(symbol)) {
        reject('Bereits in der Watchlist');
        continue;
      }
      if (this.store.symbols().length >= maxSymbols) {
        reject(`Die Watchlist ist auf ${maxSymbols} Werte begrenzt`);
        continue;
      }
      let history: History | null;
      try {
        history = await this.yahoo.history(symbol);
      } catch (error) {
        reject(error instanceof Error ? error.message : String(error));
        continue;
      }
      if (!history || history.bars.length === 0) {
        reject('Bei Yahoo Finance nicht gefunden');
        continue;
      }
      this.store.add({
        symbol,
        name: history.name,
        currency: history.currency,
        exchange: history.exchange,
      });
      try {
        await this.analyseSymbol(symbol, history);
      } catch (error) {
        this.store.saveAnalysis(
          symbol,
          null,
          null,
          error instanceof Error ? error.message : String(error),
        );
      }
      response.added.push(this.store.get(symbol)!);
    }
    return response;
  }

  private async analyseSymbol(symbol: string, prefetched?: History): Promise<Alert | null> {
    const history = prefetched ?? (await this.yahoo.history(symbol));
    if (!history) throw new Error('Kürzel bei Yahoo Finance unbekannt');
    const analysis = analyze({
      symbol,
      name: history.name,
      currency: history.currency,
      bars: history.bars,
    });
    if (!analysis) throw new Error('Zu wenig Kursdaten für eine Analyse');
    // Wurde das Kürzel während des Abrufs entfernt, nichts mehr speichern
    if (!this.store.has(symbol)) return null;
    this.store.saveAnalysis(symbol, analysis, history.bars, null);
    if (analysis.score < this.options.minScore) return null;
    const alert = this.store.addAlert(analysis, this.options.cooldownDays);
    if (alert) {
      this.log(`Chance: ${alert.name} (${alert.symbol}) mit Score ${alert.score}.`);
      try {
        await this.options.onAlert?.(alert);
      } catch (error) {
        this.log(`Meldung für ${symbol} fehlgeschlagen: ${String(error)}`);
      }
    }
    return alert;
  }
}
