/**
 * Kursdaten von Yahoo Finance (inoffizielle, frei zugängliche Schnittstelle, kein Schlüssel nötig):
 * Kürzelsuche (`/v1/finance/search`) und Tageskurse der letzten Jahre (`/v8/finance/chart`).
 */
import type { SearchResult } from '../../../shared/api-types.js';
import type { Bar } from '../analysis/analyzer.js';

export type FetchFn = typeof fetch;

export class YahooError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'YahooError';
  }
}

const BASE_URL = 'https://query1.finance.yahoo.com';
const USER_AGENT = 'Mozilla/5.0 (compatible; stock-radar-addon)';

/** Wertpapierarten, die die Suche anbietet */
const SEARCH_TYPES = new Set(['EQUITY', 'ETF', 'INDEX', 'MUTUALFUND', 'CRYPTOCURRENCY']);

const BERLIN_DATE = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });

/** Unix-Zeit (Sekunden) → ISO-Datum in deutscher Zeit. */
export const berlinDate = (seconds: number): string => BERLIN_DATE.format(new Date(seconds * 1000));

/** Tageskurse eines Kürzels samt Stammdaten */
export interface History {
  symbol: string;
  name: string;
  currency: string;
  exchange: string;
  bars: Bar[];
}

interface ChartResult {
  meta?: Record<string, unknown>;
  timestamp?: unknown;
  indicators?: { quote?: { close?: unknown; volume?: unknown }[] };
}

export interface YahooOptions {
  fetchFn?: FetchFn;
  baseUrl?: string;
}

/** Gültiges Yahoo-Kürzel: Buchstaben, Ziffern und `.-^=`, höchstens 20 Zeichen */
export const SYMBOL_PATTERN = /^[A-Z0-9^][A-Z0-9.\-=^]{0,19}$/;

export const normalizeSymbol = (symbol: string): string => symbol.trim().toUpperCase();

export class YahooClient {
  private readonly fetchFn: FetchFn;
  private readonly baseUrl: string;

  constructor(options: YahooOptions = {}) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.baseUrl = options.baseUrl ?? BASE_URL;
  }

  private async getJson(path: string): Promise<unknown> {
    let res: Response;
    try {
      res = await this.fetchFn(`${this.baseUrl}${path}`, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      throw new YahooError(`Yahoo Finance nicht erreichbar (${String(error)})`);
    }
    if (res.status === 404) return null;
    if (!res.ok) throw new YahooError(`Yahoo Finance antwortet mit Status ${res.status}`);
    return res.json();
  }

  /** Sucht Kürzel nach Name, Kürzel, ISIN oder WKN. */
  async search(query: string): Promise<SearchResult[]> {
    const body = (await this.getJson(
      `/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=15&newsCount=0`,
    )) as { quotes?: Record<string, unknown>[] } | null;
    return (body?.quotes ?? [])
      .filter((q) => typeof q['symbol'] === 'string' && SEARCH_TYPES.has(String(q['quoteType'])))
      .map((q) => ({
        symbol: String(q['symbol']),
        name: String(q['longname'] ?? q['shortname'] ?? q['symbol']),
        exchange: String(q['exchDisp'] ?? q['exchange'] ?? ''),
        type: String(q['typeDisp'] ?? q['quoteType']),
      }));
  }

  /**
   * Tagesschlusskurse und Volumen der letzten zwei Jahre (genug für die 200-Tage-Linie samt
   * Kreuzungen). `null` = Kürzel unbekannt.
   */
  async history(symbol: string, range = '2y'): Promise<History | null> {
    const body = (await this.getJson(
      `/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=${range}`,
    )) as { chart?: { result?: ChartResult[] | null } } | null;
    const result = body?.chart?.result?.[0];
    if (!result) return null;
    const meta = result.meta ?? {};
    const timestamps = Array.isArray(result.timestamp) ? (result.timestamp as unknown[]) : [];
    const quote = result.indicators?.quote?.[0];
    const closes = Array.isArray(quote?.close) ? (quote.close as unknown[]) : [];
    const volumes = Array.isArray(quote?.volume) ? (quote.volume as unknown[]) : [];

    const byDate = new Map<string, Bar>();
    timestamps.forEach((ts, i) => {
      const close = closes[i];
      if (typeof close !== 'number' || !Number.isFinite(close) || close <= 0) return;
      const volume = volumes[i];
      // Bei mehreren Werten am selben Tag (laufender Handelstag) gewinnt der letzte
      byDate.set(berlinDate(Number(ts)), {
        date: berlinDate(Number(ts)),
        close,
        volume: typeof volume === 'number' && Number.isFinite(volume) ? volume : null,
      });
    });

    return {
      symbol: String(meta['symbol'] ?? symbol),
      name: String(meta['longName'] ?? meta['shortName'] ?? symbol),
      currency: String(meta['currency'] ?? ''),
      exchange: String(meta['fullExchangeName'] ?? meta['exchangeName'] ?? ''),
      bars: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
    };
  }
}
