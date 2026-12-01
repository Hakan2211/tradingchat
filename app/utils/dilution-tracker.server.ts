import { prisma } from './db.server';

/**
 * DilutionTracker API client, complimentary plan.
 *
 * Auth is an `x-api-key` header from DILUTIONTRACKER_API_KEY; with no key every
 * call answers `unavailable: no_key` and the ticker panel simply omits the
 * DilutionTracker sections. Errors are RFC 7807 problem documents whose `type`
 * tells a MONTHLY QUOTA (".../quota-exceeded") apart from a PER-MINUTE RATE
 * LIMIT (".../rate-limit-exceeded") -- they need opposite handling: one is
 * over until the 1st, the other in seconds.
 *
 * The budget is the design constraint. The plan meters several endpoints by
 * distinct tickers per calendar month, and that budget belongs to the whole
 * community, not to each member:
 *
 *   float, market cap, cash, shares outstanding   100 tickers / month
 *   dilution rating                                20 tickers / month
 *   dilution instruments                           10 tickers / month
 *
 * So:
 *   - FREE endpoints (profile, splits, major developments, SEC filings) load
 *     with the ticker panel.
 *   - METERED endpoints load only when a member asks, from a button that says
 *     what it costs. Nothing metered ever runs from the ingest loop.
 *   - Every response, 404s included, is cached in `DilutionTrackerCache`.
 *     A ticker already counted this month costs nothing to re-fetch, so the
 *     metered TTL only has to keep the numbers fresh, not ration the quota.
 *
 * Response shapes were read off the live API on 2026-12-01 (see the readers
 * in routes/resources/ticker-intel.tsx). Quantities are in MILLIONS: float
 * 0.59 is 590k shares, estCurrentCash 4.43 is $4.43M. A symbol outside DT's
 * coverage answers 400 "invalid-ticker", which reads as not-found. Run
 * `npm run dt:probe -- TICKER` to see every endpoint's real answer again.
 */

export const DT_BASE_URL = 'https://api.dilutiontracker.com';
const TIMEOUT_MS = 8_000;

const HOUR = 60 * 60_000;

export type DtEndpoint = {
  /** Cache-key prefix and the name the panel uses. */
  key: string;
  path: (ticker: string) => string;
  ttlMs: number;
  /** Counts against a distinct-tickers-per-month quota. */
  metered: boolean;
  /** The plan's monthly ticker allowance, for the "N left" label. */
  monthlyTickers?: number;
};

export const DT_ENDPOINTS = {
  profile: {
    key: 'profile',
    path: (t) => `/v2/company/profile/${t}`,
    ttlMs: 7 * 24 * HOUR,
    metered: false,
  },
  splits: {
    key: 'splits',
    path: (t) => `/v2/splits/${t}`,
    ttlMs: 12 * HOUR,
    metered: false,
  },
  developments: {
    key: 'developments',
    path: (t) => `/v2/major-developments/${t}`,
    ttlMs: 2 * HOUR,
    metered: false,
  },
  filings: {
    key: 'filings',
    path: (t) => `/v2/sec-filings?ticker=${t}`,
    ttlMs: 30 * 60_000,
    metered: false,
  },
  float: {
    key: 'float',
    path: (t) => `/v2/float/${t}`,
    ttlMs: 24 * HOUR,
    metered: true,
    monthlyTickers: 100,
  },
  cash: {
    key: 'cash',
    path: (t) => `/v2/cash-position/${t}`,
    ttlMs: 24 * HOUR,
    metered: true,
    monthlyTickers: 100,
  },
  rating: {
    key: 'rating',
    path: (t) => `/v2/dilution/ratings/${t}`,
    ttlMs: 24 * HOUR,
    metered: true,
    monthlyTickers: 20,
  },
  shares: {
    key: 'shares',
    path: (t) => `/v2/shares-outstanding/${t}`,
    ttlMs: 24 * HOUR,
    metered: true,
    monthlyTickers: 100,
  },
} satisfies Record<string, DtEndpoint>;

export type DtEndpointName = keyof typeof DT_ENDPOINTS;

export const DT_FREE_ENDPOINTS: DtEndpointName[] = [
  'profile',
  'splits',
  'developments',
  'filings',
];
export const DT_METERED_ENDPOINTS: DtEndpointName[] = ['float', 'cash', 'rating', 'shares'];

export type DtUnavailableReason =
  | 'no_key'
  | 'quota'
  | 'rate_limited'
  | 'plan'
  | 'upstream';

export type DtResult<T = unknown> =
  | { status: 'ok'; data: T; fetchedAt: string; cached: boolean }
  | { status: 'not_found' }
  | { status: 'unavailable'; reason: DtUnavailableReason };

export function dilutionTrackerEnabled(): boolean {
  return Boolean(process.env.DILUTIONTRACKER_API_KEY);
}

/** Ticker symbols only -- this string is interpolated into a URL path. */
export function normalizeDtTicker(raw: string): string | null {
  const ticker = raw.trim().toUpperCase();
  return /^[A-Z][A-Z0-9.\-]{0,9}$/.test(ticker) ? ticker : null;
}

/**
 * An endpoint whose MONTHLY quota ran out stays closed until the 1st (UTC),
 * which is when the plan resets. In memory on purpose: a restart costs at
 * most one more 429 per endpoint, and the answer to that 429 re-closes it.
 */
const quotaClosedUntil = new Map<string, number>();

function startOfNextMonthUtc(now = new Date()): number {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
}

/** Same endpoint, same ticker, same moment: one request, shared. */
const inFlight = new Map<string, Promise<DtResult>>();

type RawResponse = { status: number; body: unknown; problemType?: string };

async function request(path: string): Promise<RawResponse> {
  const key = process.env.DILUTIONTRACKER_API_KEY!;
  const response = await fetch(`${DT_BASE_URL}${path}`, {
    headers: { 'x-api-key': key, accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const problemType =
    body && typeof body === 'object' && 'type' in body
      ? String((body as { type: unknown }).type)
      : undefined;
  return { status: response.status, body, problemType };
}

function isEmpty(body: unknown): boolean {
  if (body == null) return true;
  if (Array.isArray(body)) return body.length === 0;
  if (typeof body === 'object') return Object.keys(body as object).length === 0;
  return false;
}

/**
 * Fetch one endpoint for one ticker, through the cache.
 *
 * Successes and not-founds are cached for the endpoint's TTL. Quota, rate
 * limits and upstream errors are never cached as data -- they say nothing
 * about the ticker.
 */
export async function getDt(
  name: DtEndpointName,
  rawTicker: string
): Promise<DtResult> {
  if (!dilutionTrackerEnabled()) return { status: 'unavailable', reason: 'no_key' };
  const ticker = normalizeDtTicker(rawTicker);
  if (!ticker) return { status: 'not_found' };

  const endpoint: DtEndpoint = DT_ENDPOINTS[name];
  const cacheKey = `${endpoint.key}:${ticker}`;

  const cached = await prisma.dilutionTrackerCache
    .findUnique({ where: { key: cacheKey } })
    .catch(() => null);
  if (cached && Date.now() - cached.fetchedAt.getTime() < endpoint.ttlMs) {
    if (cached.status !== 200) return { status: 'not_found' };
    return {
      status: 'ok',
      data: JSON.parse(cached.body),
      fetchedAt: cached.fetchedAt.toISOString(),
      cached: true,
    };
  }

  if ((quotaClosedUntil.get(endpoint.key) ?? 0) > Date.now()) {
    return staleOr(cached, { status: 'unavailable', reason: 'quota' });
  }

  const pending = inFlight.get(cacheKey);
  if (pending) return pending;

  const work = (async (): Promise<DtResult> => {
    let raw: RawResponse;
    try {
      raw = await request(endpoint.path(ticker));
    } catch (error) {
      console.warn(`[dilutiontracker] ${cacheKey} failed:`, error);
      return staleOr(cached, { status: 'unavailable', reason: 'upstream' });
    }

    if (raw.status === 429) {
      if (raw.problemType?.includes('quota')) {
        quotaClosedUntil.set(endpoint.key, startOfNextMonthUtc());
        return staleOr(cached, { status: 'unavailable', reason: 'quota' });
      }
      return staleOr(cached, { status: 'unavailable', reason: 'rate_limited' });
    }
    if (raw.status === 401 || raw.status === 403) {
      return { status: 'unavailable', reason: 'plan' };
    }

    // 400 is what the API answers for a symbol it has no profile for; 404
    // for one it has never heard of. Both mean "nothing to show".
    const notFound =
      raw.status === 400 || raw.status === 404 || (raw.status === 200 && isEmpty(raw.body));
    if (raw.status !== 200 && !notFound) {
      return staleOr(cached, { status: 'unavailable', reason: 'upstream' });
    }

    const status = notFound ? 404 : 200;
    const row = {
      status,
      body: notFound ? 'null' : JSON.stringify(raw.body),
      fetchedAt: new Date(),
    };
    await prisma.dilutionTrackerCache
      .upsert({ where: { key: cacheKey }, create: { key: cacheKey, ...row }, update: row })
      .catch((error) => console.warn('[dilutiontracker] cache write failed:', error));

    if (notFound) return { status: 'not_found' };
    return {
      status: 'ok',
      data: raw.body,
      fetchedAt: row.fetchedAt.toISOString(),
      cached: false,
    };
  })().finally(() => inFlight.delete(cacheKey));

  inFlight.set(cacheKey, work);
  return work;
}

/**
 * When DilutionTracker cannot answer right now, an expired cached answer is
 * still better than nothing -- float from last week beats an error message.
 */
function staleOr(
  cached: { status: number; body: string; fetchedAt: Date } | null,
  fallback: DtResult
): DtResult {
  if (cached?.status === 200) {
    return {
      status: 'ok',
      data: JSON.parse(cached.body),
      fetchedAt: cached.fetchedAt.toISOString(),
      cached: true,
    };
  }
  return fallback;
}

/**
 * Whatever the cache already holds, WITHOUT calling DilutionTracker -- even if
 * the row is past its TTL. This is how the panel shows float and cash for a
 * ticker someone already paid for this month, on open, at no cost.
 */
export async function getDtCached(
  name: DtEndpointName,
  rawTicker: string
): Promise<DtResult | null> {
  const ticker = normalizeDtTicker(rawTicker);
  if (!ticker) return null;
  const row = await prisma.dilutionTrackerCache
    .findUnique({ where: { key: `${DT_ENDPOINTS[name].key}:${ticker}` } })
    .catch(() => null);
  if (!row) return null;
  if (row.status !== 200) return { status: 'not_found' };
  return {
    status: 'ok',
    data: JSON.parse(row.body),
    fetchedAt: row.fetchedAt.toISOString(),
    cached: true,
  };
}

/**
 * Recent S-1 offerings, market-wide: one free request, cached for an hour and
 * shared by every panel. Each row carries the deal size, the float before the
 * offering and the underwriter -- the facts that decide a small-cap S-1 trade.
 */
const S1_KEY = 's1:ALL';
const S1_TTL_MS = HOUR;
let s1Memo: { at: number; rows: unknown[] } | null = null;

export async function getRecentS1s(): Promise<unknown[]> {
  if (!dilutionTrackerEnabled()) return [];
  if (s1Memo && Date.now() - s1Memo.at < S1_TTL_MS) return s1Memo.rows;
  const cached = await prisma.dilutionTrackerCache
    .findUnique({ where: { key: S1_KEY } })
    .catch(() => null);
  const cachedRows = (): unknown[] => {
    const parsed: unknown = cached ? JSON.parse(cached.body) : [];
    return Array.isArray(parsed) ? parsed : [];
  };
  if (cached && Date.now() - cached.fetchedAt.getTime() < S1_TTL_MS) {
    const rows = cachedRows();
    s1Memo = { at: cached.fetchedAt.getTime(), rows };
    return rows;
  }
  try {
    const raw = await request('/v2/dilution/s1');
    if (raw.status !== 200 || !Array.isArray(raw.body)) return cachedRows();
    const row = { status: 200, body: JSON.stringify(raw.body), fetchedAt: new Date() };
    await prisma.dilutionTrackerCache
      .upsert({ where: { key: S1_KEY }, create: { key: S1_KEY, ...row }, update: row })
      .catch(() => {});
    const rows: unknown[] = raw.body;
    s1Memo = { at: Date.now(), rows };
    return rows;
  } catch {
    return cachedRows();
  }
}

/** Fetch several endpoints for one ticker, side by side. */
export async function getDtMany<N extends DtEndpointName>(
  names: N[],
  ticker: string
): Promise<Record<N, DtResult>> {
  const results = await Promise.all(names.map((name) => getDt(name, ticker)));
  return Object.fromEntries(names.map((name, i) => [name, results[i]])) as Record<
    N,
    DtResult
  >;
}
