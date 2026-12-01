import type { NewsFeedItem } from './types';

/**
 * The ticker panel's payload. Client-safe: types and pure helpers only.
 *
 * DilutionTracker sections are normalised on the server from the shapes the
 * API was seen returning on 2026-12-01. All share counts and dollar amounts
 * here are in MILLIONS, as DilutionTracker sends them.
 */

export type DtState =
  | { state: 'ok'; fetchedAt: string }
  | { state: 'not_found' }
  | { state: 'unavailable'; reason: string };

export type DtProfile = {
  companyName: string | null;
  description: string | null;
  sector: string | null;
  industry: string | null;
  exchange: string | null;
  country: string | null;
  usState: string | null;
  website: string | null;
  isDelisted: boolean;
};

export type DtDevelopment = { id: string; publishedAt: string; text: string };
export type DtSplit = { status: string; date: string | null; ratio: string | null };
export type DtFiling = {
  id: string;
  form: string | null;
  filedAt: string | null;
  description: string | null;
  url: string | null;
};

/** An S-1 offering DilutionTracker is tracking as in progress. */
export type DtPendingS1 = {
  name: string | null;
  status: string | null;
  initiatedAt: string | null;
  dealSizeUsd: number | null;
  floatBeforeMillions: number | null;
  warrantCoverage: number | null;
  underwriter: string | null;
};

export type DtRating = {
  overall: string | null;
  offeringAbility: string | null;
  overheadSupply: string | null;
  historicalDilution: string | null;
  cashNeed: string | null;
};

export type DtCash = {
  estCashMillions: number | null;
  runwayMonths: number | null;
  lastReportedCashMillions: number | null;
  lastReportedCashDate: string | null;
  quarterlyOpCashflowMillions: number | null;
};

export type DtShares = {
  currentMillions: number | null;
  asOf: string | null;
  fullyDilutedMillions: number | null;
  /** e.g. [{ label: 'S-1 offering', millions: 1.12 }] */
  dilutionByInstrument: { label: string; millions: number }[];
  price: number | null;
};

export type TickerIntelMetered = {
  ticker: string;
  /** Oldest fetch time across the four, for "loaded 3h ago". */
  loadedAt: string | null;
  float: { status: DtState; millions: number | null };
  cash: { status: DtState; data: DtCash | null };
  rating: { status: DtState; data: DtRating | null };
  shares: { status: DtState; data: DtShares | null };
};

export type TickerIntel = {
  ticker: string;
  company: {
    name: string | null;
    exchange: string | null;
    cik: string | null;
    marketCap: number | null;
  };
  community: {
    onScanner: boolean;
    themes: string[];
  };
  /** Every recent item for this ticker, whatever the feed's filters say. */
  news: NewsFeedItem[];
  dt: {
    enabled: boolean;
    profile: { status: DtState; data: DtProfile | null };
    developments: { status: DtState; data: DtDevelopment[] };
    splits: { status: DtState; data: DtSplit[] };
    filings: { status: DtState; data: DtFiling[] };
    pendingS1: DtPendingS1 | null;
    /**
     * Metered data ALREADY in the cache, served without spending anything.
     * Null when nobody has loaded this ticker yet -- then the panel offers
     * the "Load dilution data" button.
     */
    metered: TickerIntelMetered | null;
  };
};

/** EDGAR's own company browser -- every filing, free, always available. */
export function edgarCompanyUrl(cik: string | null, ticker: string): string {
  return cik
    ? `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&owner=include&count=40`
    : `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${encodeURIComponent(ticker)}&owner=include&count=40`;
}

export function dilutionTrackerUrl(ticker: string): string {
  return `https://dilutiontracker.com/app/search/${encodeURIComponent(ticker)}`;
}

export const DT_REASON_LABELS: Record<string, string> = {
  no_key: 'DilutionTracker is not connected.',
  quota: "This month's DilutionTracker allowance is used up. It resets on the 1st.",
  rate_limited: 'DilutionTracker is rate limiting. Try again in a minute.',
  plan: 'Not included in the DilutionTracker plan.',
  upstream: 'DilutionTracker did not answer. Try again shortly.',
};

/** 0.59 -> "590K", 24.9 -> "24.9M", 1500 -> "1.5B". Input in millions. */
export function formatMillions(millions: number | null | undefined, prefix = ''): string | null {
  if (millions == null || !Number.isFinite(millions)) return null;
  const abs = Math.abs(millions);
  const sign = millions < 0 ? '-' : '';
  if (abs >= 1000) return `${sign}${prefix}${(abs / 1000).toFixed(1).replace(/\.0$/, '')}B`;
  if (abs >= 1) return `${sign}${prefix}${abs.toFixed(abs >= 100 ? 0 : 1).replace(/\.0$/, '')}M`;
  return `${sign}${prefix}${Math.round(abs * 1000)}K`;
}
