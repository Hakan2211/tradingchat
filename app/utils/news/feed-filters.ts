import {
  DEFAULT_CAP_SEGMENT,
  isSmallCap,
  parseCapSegment,
  SMALL_CAP_MAX,
  type CapSegment,
} from './constants';
import type { NewsFeedItem } from './types';

/**
 * The feed's filters as the BROWSER sees them, read from the URL.
 *
 * The loader applies the same filters in SQL (`getNewsPage`); this copy exists
 * for live pushes. The socket sends every item to every member, so without it
 * a large-cap story arriving over the socket would land in the Small caps tab
 * -- which is exactly the "why is this so crowded" the redesign is fixing.
 * Keep the two in step.
 */
export type FeedFilters = {
  cap: CapSegment;
  /** The search box: a ticker or a headline keyword. */
  query: string;
  catalysts: string[];
  sources: string[];
  minScore: number;
  withTickerOnly: boolean;
};

export function readFeedFilters(params: URLSearchParams): FeedFilters {
  const minScore = Number(params.get('minScore'));
  return {
    cap: parseCapSegment(params.get('cap')),
    query: (params.get('q') ?? params.get('ticker') ?? '').trim(),
    catalysts: params.getAll('catalyst'),
    sources: params.getAll('source'),
    minScore: Number.isFinite(minScore) && minScore > 0 ? minScore : 0,
    withTickerOnly: params.get('anyTicker') !== '1',
  };
}

/** How many filters narrow the feed beyond the defaults, for the Reset button. */
export function activeFilterCount(filters: FeedFilters): number {
  return (
    (filters.query ? 1 : 0) +
    (filters.catalysts.length ? 1 : 0) +
    (filters.sources.length ? 1 : 0) +
    (filters.minScore ? 1 : 0) +
    (filters.withTickerOnly ? 0 : 1)
  );
}

export function itemInCapSegment(item: NewsFeedItem, cap: CapSegment): boolean {
  if (cap === 'all') return true;
  if (item.tickers.length === 0) return false;
  // Same rule as `getNewsPage`: a known cap outvotes an unknown one, so a
  // mega cap's OTC line cannot drag its filings into Small caps.
  const known = item.tickers
    .map((ticker) => item.marketCaps?.[ticker] ?? null)
    .filter((value): value is number => value !== null);
  if (cap === 'large') return known.some((value) => value >= SMALL_CAP_MAX);
  return known.length === 0 ? true : known.some((value) => isSmallCap(value));
}

export function matchesFeedFilters(item: NewsFeedItem, filters: FeedFilters): boolean {
  if (!itemInCapSegment(item, filters.cap)) return false;
  if (filters.query) {
    const upper = filters.query.toUpperCase();
    const hit =
      item.tickers.some((ticker) => ticker.includes(upper)) ||
      item.headline.toUpperCase().includes(upper);
    if (!hit) return false;
  } else if (filters.withTickerOnly && item.tickers.length === 0) {
    return false;
  }
  if (filters.catalysts.length && !filters.catalysts.includes(item.catalyst)) return false;
  if (filters.sources.length && !filters.sources.includes(item.feedKey)) return false;
  if (filters.minScore && item.score < filters.minScore) return false;
  return true;
}

export { DEFAULT_CAP_SEGMENT };
