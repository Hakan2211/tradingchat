import type { MoveReading } from './desk-rules';

/**
 * "Did the stock react to the headline?" -- from Nasdaq's intraday chart.
 *
 * `api.nasdaq.com/api/quote/{SYM}/chart` returns today's trades from 04:00 ET
 * as epoch-ms points, plus last price, previous close and day change. Free, no
 * key, but unofficial (the same family as the screener behind the market-cap
 * split), so every failure answers null and the desk treats null as "cannot
 * tell" -- never as "not moving".
 *
 * The move is measured from the LAST TRADE BEFORE THE HEADLINE to the latest
 * trade. A headline before today's first trade measures from the previous
 * close.
 */

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36';

type ChartPoint = { x?: number; y?: number };
type ChartBody = {
  data?: {
    lastSalePrice?: string;
    previousClose?: string;
    percentageChange?: string;
    chart?: ChartPoint[];
  } | null;
};

function money(value: string | undefined): number | null {
  if (!value) return null;
  const n = Number(value.replace(/[$,%+\s]/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** Pure, for testing: read a chart body against the headline time. */
export function readMove(body: ChartBody, headlineAtMs: number): MoveReading | null {
  const data = body?.data;
  if (!data) return null;
  const points = (data.chart ?? [])
    .filter((p): p is { x: number; y: number } => typeof p.x === 'number' && typeof p.y === 'number')
    .sort((a, b) => a.x - b.x);
  const previousClose = money(data.previousClose);
  const last = points.length ? points[points.length - 1].y : money(data.lastSalePrice);

  let before: number | null = null;
  for (const point of points) {
    if (point.x <= headlineAtMs) before = point.y;
    else break;
  }
  const base = before ?? previousClose;

  const movePct = base && last ? ((last - base) / base) * 100 : null;
  const dayPct = money(data.percentageChange);
  return { movePct, dayPct, lastPrice: last };
}

export async function fetchMove(ticker: string, headlineAtMs: number): Promise<MoveReading | null> {
  if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(ticker)) return null;
  try {
    const response = await fetch(
      `https://api.nasdaq.com/api/quote/${encodeURIComponent(ticker)}/chart?assetclass=stocks`,
      {
        headers: { 'user-agent': BROWSER_UA, accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      }
    );
    if (!response.ok) return null;
    return readMove((await response.json()) as ChartBody, headlineAtMs);
  } catch {
    return null;
  }
}
