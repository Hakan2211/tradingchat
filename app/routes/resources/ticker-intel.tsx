// app/routes/resources/ticker-intel.tsx
import { type LoaderFunctionArgs, data } from 'react-router';
import { prisma } from '#/utils/db.server';
import { requireNewsAccess, toFeedItem } from '#/utils/news.server';
import {
  DT_FREE_ENDPOINTS,
  DT_METERED_ENDPOINTS,
  dilutionTrackerEnabled,
  getDtCached,
  getDtMany,
  getRecentS1s,
  normalizeDtTicker,
  type DtEndpointName,
  type DtResult,
} from '#/utils/dilution-tracker.server';
import type {
  DtCash,
  DtDevelopment,
  DtFiling,
  DtPendingS1,
  DtProfile,
  DtRating,
  DtShares,
  DtSplit,
  DtState,
  TickerIntel,
  TickerIntelMetered,
} from '#/utils/news/ticker-intel';

/**
 * The ticker panel on /news.
 *
 *   GET /resources/ticker-intel?ticker=AUUD            free sections + cached metered
 *   GET /resources/ticker-intel?ticker=AUUD&metered=1  float, cash, rating, shares
 *
 * Same guard as the feed. The metered half is a separate request on purpose:
 * it spends the community's shared DilutionTracker allowance, so it only runs
 * when a member presses the button that says so. What an earlier press already
 * paid for comes back with the free half, at no cost.
 */

const NEWS_FOR_TICKER = 25;

export async function loader({ request }: LoaderFunctionArgs) {
  await requireNewsAccess(request);
  const url = new URL(request.url);
  const ticker = normalizeDtTicker(url.searchParams.get('ticker') ?? '');
  if (!ticker) throw data({ error: 'Unknown ticker' }, { status: 400 });

  if (url.searchParams.get('metered') === '1') {
    return buildMetered(ticker, await getDtMany(DT_METERED_ENDPOINTS, ticker));
  }

  const [company, scanner, themes, newsRows, dt, s1s, cachedMetered] = await Promise.all([
    prisma.symbolUniverse.findUnique({
      where: { ticker },
      select: { name: true, exchange: true, cik: true, marketCap: true },
    }),
    prisma.scannerEntry.findFirst({
      where: { ticker, status: 'WATCHING' },
      select: { id: true },
    }),
    prisma.themeTicker.findMany({
      where: { ticker, theme: { status: 'ACTIVE' } },
      select: { theme: { select: { name: true } } },
    }),
    prisma.newsItem.findMany({
      where: { tickers: { some: { ticker } } },
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      take: NEWS_FOR_TICKER,
      include: {
        feed: { select: { name: true, tier: true } },
        tickers: { select: { ticker: true, marketCap: true } },
      },
    }),
    getDtMany(DT_FREE_ENDPOINTS, ticker),
    getRecentS1s(),
    Promise.all(DT_METERED_ENDPOINTS.map((name) => getDtCached(name, ticker))),
  ]);

  // Metered data shows on open only if ALL of it was loaded before; a half
  // set would render as a snapshot with holes in it.
  const metered = cachedMetered.every(Boolean)
    ? buildMetered(
        ticker,
        Object.fromEntries(
          DT_METERED_ENDPOINTS.map((name, i) => [name, cachedMetered[i]!])
        ) as Record<DtEndpointName, DtResult>
      )
    : null;

  const payload: TickerIntel = {
    ticker,
    company: {
      name: company?.name ?? null,
      exchange: company?.exchange ?? null,
      cik: company?.cik ?? null,
      marketCap: company?.marketCap ?? null,
    },
    community: {
      onScanner: Boolean(scanner),
      themes: [...new Set(themes.map((row) => row.theme.name))],
    },
    news: newsRows.map(toFeedItem),
    dt: {
      enabled: dilutionTrackerEnabled(),
      profile: { status: stateOf(dt.profile), data: readProfile(dt.profile) },
      developments: {
        status: stateOf(dt.developments),
        data: readDevelopments(dt.developments),
      },
      splits: { status: stateOf(dt.splits), data: readSplits(dt.splits) },
      filings: { status: stateOf(dt.filings), data: readFilings(dt.filings) },
      pendingS1: readPendingS1(s1s, ticker),
      metered,
    },
  };
  return payload;
}

function buildMetered(
  ticker: string,
  results: Record<DtEndpointName, DtResult>
): TickerIntelMetered {
  const times = DT_METERED_ENDPOINTS.map((name) => results[name])
    .filter((r): r is Extract<DtResult, { status: 'ok' }> => r.status === 'ok')
    .map((r) => r.fetchedAt)
    .sort();
  return {
    ticker,
    loadedAt: times[0] ?? null,
    float: { status: stateOf(results.float), millions: readFloat(results.float) },
    cash: { status: stateOf(results.cash), data: readCash(results.cash) },
    rating: { status: stateOf(results.rating), data: readRating(results.rating) },
    shares: { status: stateOf(results.shares), data: readShares(results.shares) },
  };
}

// --- Reading DilutionTracker responses -------------------------------------

function stateOf(result: DtResult): DtState {
  if (result.status === 'ok') return { state: 'ok', fetchedAt: result.fetchedAt };
  if (result.status === 'not_found') return { state: 'not_found' };
  return { state: 'unavailable', reason: result.reason };
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function str(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  return null;
}

function num(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

function iso(value: unknown): string | null {
  const s = str(value);
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function okObject(result: DtResult): Json | null {
  return result.status === 'ok' && isObject(result.data) ? result.data : null;
}

function okList(result: DtResult): Json[] {
  return result.status === 'ok' && Array.isArray(result.data)
    ? result.data.filter(isObject)
    : [];
}

function readProfile(result: DtResult): DtProfile | null {
  const body = okObject(result);
  if (!body) return null;
  return {
    companyName: str(body.companyName),
    description: str(body.description),
    sector: str(body.sector),
    industry: str(body.industry),
    exchange: str(body.exchange),
    country: str(body.country),
    usState: str(body.usState),
    website: str(body.website),
    isDelisted: body.isDelisted === true,
  };
}

function readDevelopments(result: DtResult): DtDevelopment[] {
  return okList(result)
    .map((row, index) => ({
      id: str(row._id) ?? String(index),
      publishedAt: iso(row.publishedDatetime) ?? '',
      text: str(row.bodyText) ?? '',
    }))
    .filter((row) => row.text && row.publishedAt)
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
    .slice(0, 6);
}

/**
 * DT stores the ratio as old-shares-per-new: 13.9 is a 1-for-13.9 reverse
 * split. Under 1 is a forward split (0.5 = 2-for-1).
 */
function readSplits(result: DtResult): DtSplit[] {
  return okList(result)
    .map((row) => {
      const ratio = num(row.splitRatio);
      return {
        status: str(row.status) ?? 'unknown',
        date: iso(row.effectiveDate),
        ratio:
          ratio == null
            ? str(row.approvedRatioRange)
            : ratio >= 1
            ? `1-for-${ratio}`
            : `${Math.round(1 / ratio)}-for-1`,
      };
    })
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
    .slice(0, 6);
}

/**
 * The filing's own form description is generic ("General form of
 * registration statement…"), so the dilutive forms get a plainer label.
 */
const FORM_LABELS: [RegExp, string][] = [
  [/^424B/, 'Prospectus'],
  [/^S-1/, 'Registration (S-1)'],
  [/^S-3/, 'Shelf registration'],
  [/^F-1/, 'Registration (F-1)'],
  [/^F-3/, 'Shelf registration'],
  [/^8-K/, 'Current report'],
  [/^6-K/, 'Foreign issuer report'],
  [/^10-Q/, 'Quarterly report'],
  [/^10-K/, 'Annual report'],
  [/^DEF 14A|^PRE 14A/, 'Proxy statement'],
  [/^SC 13[DG]|^SCHEDULE 13[DG]/, 'Ownership stake (13D/G)'],
  [/^4$/, 'Insider transaction'],
];

function readFilings(result: DtResult): DtFiling[] {
  return okList(result)
    .map((row, index) => {
      const form = str(row.formType);
      const label = form ? FORM_LABELS.find(([re]) => re.test(form))?.[1] : undefined;
      return {
        id: str(row.accessionNo) ?? String(index),
        form,
        filedAt: iso(row.filedAt),
        description: label ?? str(row.description),
        url: str(row.filingUrl),
      };
    })
    .sort((a, b) => (b.filedAt ?? '').localeCompare(a.filedAt ?? ''))
    .slice(0, 12);
}

function readPendingS1(rows: unknown[], ticker: string): DtPendingS1 | null {
  const row = rows.filter(isObject).find((r) => str(r.ticker)?.toUpperCase() === ticker);
  if (!row) return null;
  return {
    name: str(row.securityName),
    status: str(row.status),
    initiatedAt: iso(row.initiationDate),
    dealSizeUsd: num(row.anticipatedDealSize),
    // Sent in raw shares here, unlike the per-ticker endpoints.
    floatBeforeMillions: num(row.floatBeforeOffering) != null ? num(row.floatBeforeOffering)! / 1e6 : null,
    warrantCoverage: num(row.estimatedWarrantCoverage),
    underwriter: str(row.underwritersOrPlacementAgents),
  };
}

function readFloat(result: DtResult): number | null {
  return num(okObject(result)?.float);
}

function readCash(result: DtResult): DtCash | null {
  const body = okObject(result);
  if (!body || body.hasEstCurrentCash === false) return null;
  return {
    estCashMillions: num(body.estCurrentCash),
    runwayMonths: num(body.monthsCashRunway),
    lastReportedCashMillions: num(body.lastReportedCash),
    lastReportedCashDate: str(body.lastReportedCashDate),
    quarterlyOpCashflowMillions: num(body.quarterlyOperatingCashflow),
  };
}

function readRating(result: DtResult): DtRating | null {
  const body = okObject(result);
  if (!body || body.hasValidRating === false) return null;
  return {
    overall: str(body.overallRating),
    offeringAbility: str(body.offeringAbilityRating),
    overheadSupply: str(body.overheadSupplyRating),
    historicalDilution: str(body.historicalDilutionRating),
    cashNeed: str(body.cashNeedRating),
  };
}

const INSTRUMENT_LABELS: Record<string, string> = {
  equityLine: 'Equity line',
  s1Offering: 'S-1 offering',
  warrant: 'Warrants',
  convertible: 'Convertibles',
  convertiblePreferred: 'Conv. preferred',
  atm: 'ATM',
  shelf: 'Shelf',
};

function readShares(result: DtResult): DtShares | null {
  const body = okObject(result);
  if (!body) return null;
  const byInstrument = isObject(body.dilutedSharesByInstrument)
    ? Object.entries(body.dilutedSharesByInstrument)
        .map(([key, value]) => ({
          label:
            INSTRUMENT_LABELS[key] ??
            key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase()),
          millions: num(value) ?? 0,
        }))
        .filter((row) => row.millions > 0)
        .sort((a, b) => b.millions - a.millions)
    : [];
  const price = isObject(body.price) ? num(body.price.price) : null;
  return {
    currentMillions: num(body.currentSharesOutstanding),
    asOf: iso(body.currentSharesOutstandingDate),
    fullyDilutedMillions: num(body.fullyDilutedShares),
    dilutionByInstrument: byInstrument,
    price,
  };
}
