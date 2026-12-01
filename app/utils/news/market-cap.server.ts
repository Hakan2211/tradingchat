import { prisma } from '../db.server';
import { invalidateUniverseCache } from './tickers';
import { toTradingWallClock } from '../trading-time';

/**
 * Market caps for the Small caps / Large caps split.
 *
 * Source: the Nasdaq screener's download endpoint -- one request returns every
 * Nasdaq, NYSE and AMEX listing (7,372 rows on 2026-12-01) with its market cap.
 * Free, no key. It is an unofficial endpoint, so the refresh is built to fail
 * soft: a failed day keeps yesterday's caps, which is fine for a number that
 * only decides which tab a story lands on.
 *
 * Deliberately NOT DilutionTracker: its market-cap endpoint is metered at 100
 * distinct tickers a month on the complimentary plan, and this needs ~6,000
 * every day.
 */

const SCREENER_URL =
  'https://api.nasdaq.com/api/screener/stocks?tableonly=true&download=true';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36';

type ScreenerRow = { symbol?: string; marketCap?: string | number | null };

/** Nasdaq writes class shares as `BRK/A`; the SEC file and the feed use `BRK-A`. */
export function normalizeScreenerSymbol(symbol: string): string {
  return symbol.trim().toUpperCase().replace(/[/^]/g, '-');
}

/** Screener caps are strings like "50788073404.00"; 0 and blanks mean unknown. */
export function parseScreener(payload: unknown): Map<string, number> {
  const rows = (payload as { data?: { rows?: ScreenerRow[] } })?.data?.rows;
  const caps = new Map<string, number>();
  if (!Array.isArray(rows)) return caps;
  for (const row of rows) {
    if (!row?.symbol) continue;
    const cap = Number(row.marketCap);
    if (!Number.isFinite(cap) || cap <= 0) continue;
    caps.set(normalizeScreenerSymbol(row.symbol), cap);
  }
  return caps;
}

export async function fetchScreenerCaps(): Promise<Map<string, number>> {
  const response = await fetch(SCREENER_URL, {
    headers: { 'user-agent': BROWSER_UA, accept: 'application/json' },
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`screener HTTP ${response.status}`);
  const caps = parseScreener(await response.json());
  // A near-empty answer is a broken response, not a market where every
  // company vanished. Refusing it keeps yesterday's caps in place.
  if (caps.size < 1000) throw new Error(`screener returned only ${caps.size} caps`);
  return caps;
}

export type CapRefreshResult = { updated: number; cleared: number; stamped: number };

/**
 * Write today's caps onto SymbolUniverse, then re-stamp every NewsTicker from
 * it so stories already in the feed move tabs when a name crosses $2B.
 */
export async function refreshMarketCaps(
  caps?: Map<string, number>
): Promise<CapRefreshResult> {
  const fresh = caps ?? (await fetchScreenerCaps());
  const now = new Date();

  const universe = await prisma.symbolUniverse.findMany({
    select: { ticker: true, marketCap: true },
  });

  let updated = 0;
  let cleared = 0;
  const writes = [];
  for (const row of universe) {
    const cap = fresh.get(row.ticker) ?? null;
    if (cap === row.marketCap) continue;
    if (cap === null) cleared++;
    else updated++;
    writes.push(
      prisma.symbolUniverse.update({
        where: { ticker: row.ticker },
        data: { marketCap: cap, capUpdatedAt: now },
      })
    );
  }
  // Chunked like the universe seed: SQLite takes one statement per update.
  for (let i = 0; i < writes.length; i += 500) {
    await prisma.$transaction(writes.slice(i, i + 500));
  }

  // One statement for the whole join table. Retention keeps it small.
  const stamped = await prisma.$executeRaw`
    UPDATE "NewsTicker"
    SET "marketCap" = (
      SELECT "marketCap" FROM "SymbolUniverse"
      WHERE "SymbolUniverse"."ticker" = "NewsTicker"."ticker"
    )`;

  invalidateUniverseCache();
  return { updated, cleared, stamped };
}

/** 06:00 ET: before the pre-market gets busy, after the screener has rolled. */
const REFRESH_HOUR_ET = 6;
/** On boot, skip the refresh if caps are younger than this. */
const STALE_AFTER_MS = 20 * 60 * 60_000;

function nextRefreshAt(now: Date): Date {
  // Step forward in 15-minute increments until the ET wall clock reads 06:00.
  // Crude, but DST-proof without a timezone library, and it runs once a day.
  const step = 15 * 60_000;
  let at = new Date(Math.ceil((now.getTime() + 1) / step) * step);
  for (let i = 0; i < 4 * 24 + 8; i++) {
    const et = toTradingWallClock(at);
    if (et.getHours() === REFRESH_HOUR_ET && et.getMinutes() === 0) return at;
    at = new Date(at.getTime() + step);
  }
  return new Date(now.getTime() + 24 * 60 * 60_000);
}

/**
 * Daily refresh, plus one at boot when the caps are stale (a fresh database,
 * or a deploy after a day the process was down). Runs behind the same
 * NEWS_INGEST_ENABLED flag as the poller, which is what keeps it to one
 * process.
 */
export function startMarketCapRefresh(): () => void {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;

  async function run(reason: string) {
    if (stopped) return;
    try {
      const result = await refreshMarketCaps();
      console.log(
        `[news] market caps (${reason}): ${result.updated} updated, ` +
          `${result.cleared} cleared, ${result.stamped} feed tickers re-stamped.`
      );
    } catch (error) {
      console.warn('[news] market cap refresh failed (keeping old caps):', error);
    }
  }

  function scheduleNext() {
    if (stopped) return;
    const now = new Date();
    timer = setTimeout(async () => {
      await run('daily');
      scheduleNext();
    }, nextRefreshAt(now).getTime() - now.getTime());
  }

  void (async () => {
    const newest = await prisma.symbolUniverse
      .findFirst({
        where: { capUpdatedAt: { not: null } },
        orderBy: { capUpdatedAt: 'desc' },
        select: { capUpdatedAt: true },
      })
      .catch(() => null);
    const age = newest?.capUpdatedAt
      ? Date.now() - newest.capUpdatedAt.getTime()
      : Infinity;
    if (age > STALE_AFTER_MS) await run('boot');
    scheduleNext();
  })();

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
