/**
 * Live-ish quotes for many tickers at once, for Themes and the Scanner.
 *
 * Source: Nasdaq's watchlist endpoint, which returns last price, change,
 * volume, previous close and market status for up to ~25 symbols in ONE
 * request (verified 2026-12-01, pre-market prices included). Free, no key,
 * unofficial -- the same family as the market-cap screener and the News
 * Desk's chart reader -- so everything here fails soft: a symbol that does not
 * come back is simply absent, and the UI shows "—".
 *
 * Cached per symbol for QUOTE_TTL_MS in memory: a page of 30 tickers polled by
 * 20 open tabs is still one upstream request per 20 seconds.
 */

import type { Quote } from './quote-types';
export type { Quote };

const QUOTE_TTL_MS = 20_000;
const BATCH = 20;
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36';

const cache = new Map<string, { at: number; quote: Quote }>();

function num(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const n = Number(value.replace(/[$,%+\s]/g, ''));
  return Number.isFinite(n) ? n : null;
}

type WatchlistRow = {
  symbol?: string;
  lastSalePrice?: string;
  percentageChange?: string;
  volume?: string;
  previousClosePrice?: number;
  marketStatus?: string;
  lastTradeTimestampDateTime?: string;
};

export function parseWatchlist(body: unknown): Quote[] {
  const rows = (body as { data?: WatchlistRow[] | null })?.data;
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row) => row?.symbol)
    .map((row) => ({
      ticker: normalize(row.symbol!),
      price: num(row.lastSalePrice),
      changePct: num(row.percentageChange),
      volume: num(row.volume),
      previousClose: num(row.previousClosePrice),
      marketStatus: row.marketStatus ?? null,
      asOf: row.lastTradeTimestampDateTime ?? null,
    }));
}

/** Nasdaq writes class shares as BRK/A; the app uses BRK-A. */
function normalize(symbol: string): string {
  return symbol.trim().toUpperCase().replace('/', '-');
}

const VALID = /^[A-Z][A-Z0-9.\-]{0,9}$/;

async function fetchBatch(tickers: string[], assetClass: 'stocks' | 'etf' = 'stocks'): Promise<Quote[]> {
  const query = tickers
    .map((t) => `symbol=${encodeURIComponent(`${t.toLowerCase().replace('-', '/')}|${assetClass}`)}`)
    .join('&');
  try {
    const response = await fetch(`https://api.nasdaq.com/api/quote/watchlist?${query}`, {
      headers: { 'user-agent': BROWSER_UA, accept: 'application/json' },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return [];
    return parseWatchlist(await response.json());
  } catch {
    return [];
  }
}

export async function getQuotes(raw: string[]): Promise<Record<string, Quote>> {
  const tickers = [...new Set(raw.map(normalize))].filter((t) => VALID.test(t)).slice(0, 120);
  const now = Date.now();
  const out: Record<string, Quote> = {};
  const missing: string[] = [];
  for (const ticker of tickers) {
    const hit = cache.get(ticker);
    if (hit && now - hit.at < QUOTE_TTL_MS) out[ticker] = hit.quote;
    else missing.push(ticker);
  }
  const batches: string[][] = [];
  for (let i = 0; i < missing.length; i += BATCH) batches.push(missing.slice(i, i + BATCH));
  const results = await Promise.all(batches.map((batch) => fetchBatch(batch)));
  for (const quote of results.flat()) {
    cache.set(quote.ticker, { at: now, quote });
    out[quote.ticker] = quote;
  }
  // ETFs (USO, SPY...) only answer under their own asset class: one retry
  // for whatever the stocks pass did not return.
  const stillMissing = missing.filter((t) => !out[t]);
  if (stillMissing.length) {
    for (const quote of (await fetchBatch(stillMissing.slice(0, BATCH), 'etf'))) {
      cache.set(quote.ticker, { at: now, quote });
      out[quote.ticker] = quote;
    }
  }
  if (cache.size > 5000) cache.clear();
  return out;
}
