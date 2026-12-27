/**
 * Kurse von Yahoo Finance (inoffizielle, frei zugängliche Schnittstelle, kein Schlüssel nötig).
 *
 * - Kürzelsuche per ISIN (`/v1/finance/search`), bevorzugt liquide Handelsplätze in EUR (Xetra
 *   zuerst), Börse Stuttgart erst nach allen anderen
 * - aktueller Kurs und Tagesschlusskurse (`/v8/finance/chart`), auch als Verlauf über Jahre
 * - Fremdwährungen werden mit dem Devisenkurs von Yahoo in EUR umgerechnet (z. B. `USDEUR=X`)
 */

export type FetchFn = typeof fetch;

export interface Quote {
  /** Kurs in EUR */
  price: number;
  /** ISO-Datum des Kurses (Börsentag, deutsche Zeit) */
  date: string;
  /** Ursprüngliche Währung des Kürzels, z. B. `USD` */
  currency: string;
}

export class YahooError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'YahooError';
  }
}

const BASE_URL = 'https://query1.finance.yahoo.com';
const USER_AGENT = 'Mozilla/5.0 (compatible; ing-depot-addon)';

/**
 * Handelsplätze mit Kursen in EUR, in absteigender Vorliebe (Yahoo-Börsencodes). Die Reihenfolge
 * bildet grob die Liquidität ab – Yahoos Suche liefert keine Umsätze: Xetra, die Heimatbörsen der
 * Euro-Länder, dann Frankfurt und die Regionalbörsen.
 */
const EUR_EXCHANGES = [
  'GER',
  'PAR',
  'AMS',
  'MIL',
  'MCE',
  'BRU',
  'VIE',
  'LIS',
  'HEL',
  'IRL',
  'FRA',
  'MUN',
  'BER',
  'DUS',
  'HAM',
  'HAN',
];

/**
 * Börse Stuttgart: Yahoo liefert dort oft nur einen aktuellen Kurs ohne Schlusskurse vergangener
 * Tage, der zudem veraltet sein kann – daher erst nach allen anderen Handelsplätzen, auch denen in
 * Fremdwährung.
 */
const LAST_RESORT_EXCHANGES = ['STU'];

/** Rang eines Handelsplatzes für die Kürzelwahl (kleiner = besser). */
export function exchangeRank(exchange: string): number {
  const eur = EUR_EXCHANGES.indexOf(exchange);
  if (eur >= 0) return eur;
  const last = LAST_RESORT_EXCHANGES.indexOf(exchange);
  return last >= 0 ? EUR_EXCHANGES.length + 1 + last : EUR_EXCHANGES.length;
}

/** Kürzel der Börse Stuttgart (z. B. `ABC.SG`) – wird bei Gelegenheit neu gesucht. */
export const isLastResortSymbol = (symbol: string): boolean => symbol.toUpperCase().endsWith('.SG');

const BERLIN_DATE = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });

/** Unix-Zeit (Sekunden) → ISO-Datum in deutscher Zeit. */
export const berlinDate = (seconds: number): string => BERLIN_DATE.format(new Date(seconds * 1000));

const isoToUnix = (iso: string): number => Date.parse(`${iso}T00:00:00Z`) / 1000;
const DAY = 86_400;

interface SearchQuote {
  symbol?: unknown;
  exchange?: unknown;
}

/** Ausschüttung laut Yahoo: Ex-Tag und Betrag je Stück, in EUR umgerechnet */
export interface DividendEvent {
  exDate: string;
  amount: number;
  currency: string;
}

interface ChartResult {
  meta?: { currency?: unknown; regularMarketPrice?: unknown; regularMarketTime?: unknown };
  events?: { dividends?: Record<string, { amount?: unknown; date?: unknown }> };
  timestamp?: unknown;
  indicators?: { quote?: { close?: unknown }[] };
}

/**
 * Gültige Tagesschlusskurse eines Chart-Ergebnisses, aufsteigend nach Datum (deutsche Zeit); je
 * Tag zählt der letzte Eintrag.
 */
function dailyCloses(result: ChartResult): { date: string; close: number }[] {
  const timestamps = Array.isArray(result.timestamp) ? (result.timestamp as unknown[]) : [];
  const closes = result.indicators?.quote?.[0]?.close;
  const closeList = Array.isArray(closes) ? (closes as unknown[]) : [];
  const byDate = new Map<string, number>();
  timestamps.forEach((time, i) => {
    const close = Number(closeList[i]);
    if (closeList[i] === null || !Number.isFinite(close) || close <= 0) return;
    if (!Number.isFinite(Number(time))) return;
    byDate.set(berlinDate(Number(time)), close);
  });
  return [...byDate]
    .map(([date, close]) => ({ date, close }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export interface YahooOptions {
  fetchFn?: FetchFn;
  baseUrl?: string;
}

export class YahooClient {
  private readonly fetchFn: FetchFn;
  private readonly baseUrl: string;
  /** Devisenkurse je Währung und Tag (bzw. `latest`), gilt für die Lebensdauer des Clients */
  private readonly fxCache = new Map<string, Promise<number>>();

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

  /**
   * Sucht das Yahoo-Kürzel zu einer ISIN; bevorzugt liquide EUR-Handelsplätze, Stuttgart zuletzt.
   * `null` = nichts gefunden.
   */
  async findSymbol(isin: string): Promise<string | null> {
    const body = (await this.getJson(
      `/v1/finance/search?q=${encodeURIComponent(isin)}&quotesCount=10&newsCount=0`,
    )) as { quotes?: SearchQuote[] } | null;
    const quotes = (body?.quotes ?? []).filter(
      (q): q is { symbol: string; exchange?: unknown } => typeof q.symbol === 'string',
    );
    const rank = (q: { exchange?: unknown }): number => exchangeRank(String(q.exchange));
    // Stabile Sortierung: innerhalb gleicher Rangstufe bleibt Yahoos Relevanz-Reihenfolge
    return [...quotes].sort((a, b) => rank(a) - rank(b))[0]?.symbol ?? null;
  }

  private async chart(symbol: string, query: string): Promise<ChartResult | null> {
    const body = (await this.getJson(
      `/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&${query}`,
    )) as { chart?: { result?: ChartResult[] | null } } | null;
    return body?.chart?.result?.[0] ?? null;
  }

  /** Aktueller Kurs eines Kürzels, in EUR umgerechnet. `null` = Kürzel unbekannt. */
  async latest(symbol: string): Promise<Quote | null> {
    const result = await this.chart(symbol, 'range=5d');
    const price = Number(result?.meta?.regularMarketPrice);
    const time = Number(result?.meta?.regularMarketTime);
    if (!result || !Number.isFinite(price) || price <= 0 || !Number.isFinite(time)) return null;
    const currency = String(result.meta?.currency ?? 'EUR');
    return this.toEur(price, currency, null, berlinDate(time));
  }

  /**
   * Letzter Schlusskurs an oder vor `date` (bis zu 10 Tage zurück), in EUR umgerechnet.
   * `null` = für den Zeitraum liegt kein Kurs vor.
   */
  async closeOn(symbol: string, date: string): Promise<Quote | null> {
    const end = isoToUnix(date) + DAY;
    const result = await this.chart(symbol, `period1=${end - 11 * DAY}&period2=${end}`);
    if (!result) return null;
    const close = dailyCloses(result)
      .filter((c) => c.date <= date)
      .at(-1);
    if (!close) return null;
    return this.toEur(close.close, String(result.meta?.currency ?? 'EUR'), close.date, close.date);
  }

  /**
   * Tagesschlusskurse von `from` bis `to` (einschließlich), in EUR umgerechnet – Fremdwährungen
   * mit dem Devisenkurs desselben Tages (bzw. des letzten Tages davor). Eine Anfrage je Kürzel
   * (plus eine für den Devisenkurs), auch über viele Jahre. `null` = Kürzel unbekannt.
   */
  async history(symbol: string, from: string, to: string): Promise<Quote[] | null> {
    const period = `period1=${isoToUnix(from)}&period2=${isoToUnix(to) + DAY}`;
    const result = await this.chart(symbol, period);
    if (!result) return null;
    const currency = String(result.meta?.currency ?? 'EUR');
    const closes = dailyCloses(result).filter((c) => c.date >= from && c.date <= to);
    let factor = 1;
    let unit = currency;
    // Londoner Kurse in Pence
    if (unit === 'GBp' || unit === 'GBX') {
      factor = 0.01;
      unit = 'GBP';
    }
    if (unit === 'EUR') {
      return closes.map((c) => ({
        price: Math.round(c.close * factor * 10_000) / 10_000,
        date: c.date,
        currency,
      }));
    }
    if (closes.length === 0) return [];

    // Devisenkurse ab einigen Tagen vor `from`, damit auch der erste Tag einen Kurs davor hat
    const fx = await this.chart(
      `${unit}EUR=X`,
      `period1=${isoToUnix(from) - 10 * DAY}&period2=${isoToUnix(to) + DAY}`,
    );
    const rates = fx ? dailyCloses(fx) : [];
    if (rates.length === 0) throw new YahooError(`Kein Devisenkurs ${unit}→EUR verfügbar`);
    let index = 0;
    return closes.map((c) => {
      while (index + 1 < rates.length && rates[index + 1]!.date <= c.date) index++;
      // Umgerechnete Kurse auf Cent runden – mehr Stellen gibt die Umrechnung nicht her
      const price = Math.round(c.close * factor * rates[index]!.close * 100) / 100;
      return { price, date: c.date, currency };
    });
  }

  /**
   * Dividenden mit Ex-Tag zwischen `from` und `to` (einschließlich), je Stück in EUR umgerechnet
   * (aktueller Devisenkurs). `null` = Kürzel unbekannt.
   */
  async dividends(symbol: string, from: string, to: string): Promise<DividendEvent[] | null> {
    const result = await this.chart(
      symbol,
      `period1=${isoToUnix(from)}&period2=${isoToUnix(to) + DAY}&events=div`,
    );
    if (!result) return null;
    const currency = String(result.meta?.currency ?? 'EUR');
    const events: DividendEvent[] = [];
    for (const raw of Object.values(result.events?.dividends ?? {})) {
      const amount = Number(raw.amount);
      const time = Number(raw.date);
      if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(time)) continue;
      const exDate = berlinDate(time);
      if (exDate < from || exDate > to) continue;
      // Je-Stück-Beträge genauer als auf Cent umrechnen – sie werden mit dem Bestand multipliziert
      let value = amount;
      let unit = currency;
      if (unit === 'GBp' || unit === 'GBX') {
        value /= 100;
        unit = 'GBP';
      }
      if (unit !== 'EUR') value *= await this.fxRate(unit, null);
      events.push({ exDate, amount: Math.round(value * 1e6) / 1e6, currency });
    }
    return events.sort((a, b) => a.exDate.localeCompare(b.exDate));
  }

  /** Rechnet einen Kurs in EUR um; `fxDate` = Devisenkurs dieses Tages, `null` = aktueller. */
  private async toEur(
    value: number,
    currency: string,
    fxDate: string | null,
    date: string,
  ): Promise<Quote> {
    let amount = value;
    let unit = currency;
    // Londoner Kurse in Pence
    if (unit === 'GBp' || unit === 'GBX') {
      amount /= 100;
      unit = 'GBP';
    }
    if (unit === 'EUR') return { price: Math.round(amount * 10_000) / 10_000, date, currency };
    // Umgerechnete Kurse auf Cent runden – mehr Stellen gibt die Umrechnung nicht her
    amount *= await this.fxRate(unit, fxDate);
    return { price: Math.round(amount * 100) / 100, date, currency };
  }

  private fxRate(currency: string, date: string | null): Promise<number> {
    const key = `${currency}|${date ?? 'latest'}`;
    let rate = this.fxCache.get(key);
    if (!rate) {
      const symbol = `${currency}EUR=X`;
      rate = (date ? this.closeOn(symbol, date) : this.latest(symbol)).then((quote) => {
        if (!quote) throw new YahooError(`Kein Devisenkurs ${currency}→EUR verfügbar`);
        return quote.price;
      });
      // Fehlschläge nicht zwischenspeichern
      rate.catch(() => this.fxCache.delete(key));
      this.fxCache.set(key, rate);
    }
    return rate;
  }
}
