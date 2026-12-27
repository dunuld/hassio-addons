import express, { type Router } from 'express';
import type { AddSymbolsRequest, SymbolDetail } from '../../shared/api-types.js';
import { sma } from './analysis/indicators.js';
import { badRequest, notFound } from './http-error.js';
import { normalizeSymbol, type YahooClient } from './market/yahoo.js';
import type { Scanner } from './scanner.js';
import type { RadarStore } from './store.js';

/** Höchstzahl der Werte in der Watchlist (begrenzt die Abrufe bei Yahoo je Lauf) */
export const MAX_SYMBOLS = 150;
/** Kursverlauf in der Detailansicht: ein Jahr Börsentage */
const DETAIL_BARS = 252;

export interface RouteDeps {
  store: RadarStore;
  scanner: Scanner;
  yahoo: YahooClient;
}

export function apiRouter({ store, scanner, yahoo }: RouteDeps): Router {
  const router = express.Router();

  router.get('/status', (_req, res) => {
    res.json(scanner.status());
  });

  router.post('/scan', (_req, res) => {
    void scanner.scan();
    res.status(202).json(scanner.status());
  });

  router.get('/search', async (req, res) => {
    const query = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
    if (query.length < 1 || query.length > 60)
      throw badRequest('Suchbegriff fehlt oder ist zu lang');
    res.json(await yahoo.search(query));
  });

  router.get('/watchlist', (_req, res) => {
    res.json(store.list());
  });

  router.post('/watchlist', async (req, res) => {
    const body = req.body as Partial<AddSymbolsRequest> | undefined;
    const symbols = body?.symbols;
    if (
      !Array.isArray(symbols) ||
      symbols.length === 0 ||
      symbols.length > 50 ||
      !symbols.every((s) => typeof s === 'string')
    ) {
      throw badRequest('Erwartet: 1 bis 50 Kürzel in „symbols“');
    }
    const result = await scanner.addSymbols(symbols, MAX_SYMBOLS);
    res.status(result.added.length ? 201 : 200).json(result);
  });

  router.get('/watchlist/:symbol', (req, res) => {
    const symbol = normalizeSymbol(req.params['symbol'] ?? '');
    const entry = store.get(symbol);
    if (!entry) throw notFound('Kürzel nicht in der Watchlist');
    const all = store.bars(symbol);
    const closes = all.map((b) => b.close);
    const from = Math.max(0, all.length - DETAIL_BARS);
    const detail: SymbolDetail = {
      entry,
      history: all.slice(from),
      sma50: sma(closes, 50).slice(from),
      sma200: sma(closes, 200).slice(from),
    };
    res.json(detail);
  });

  router.delete('/watchlist/:symbol', (req, res) => {
    const symbol = normalizeSymbol(req.params['symbol'] ?? '');
    if (!store.remove(symbol)) throw notFound('Kürzel nicht in der Watchlist');
    res.status(204).end();
  });

  router.get('/alerts', (_req, res) => {
    res.json(store.alerts());
  });

  router.delete('/alerts', (_req, res) => {
    store.clearAlerts();
    res.status(204).end();
  });

  return router;
}
