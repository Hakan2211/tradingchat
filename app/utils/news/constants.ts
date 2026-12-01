/**
 * News constants that BOTH the server and the browser need.
 *
 * Deliberately dependency-free. `score.ts` cannot serve this purpose: it
 * imports `NewsCatalyst` and `WireTier` from `@prisma/client` as runtime
 * VALUES (it keys a lookup table off them), and importing that module from a
 * route component pulls Prisma into the client bundle, where it is undefined —
 * which crashed the /news page on hydration with
 * "Cannot read properties of undefined (reading 'OFFERING')".
 *
 * Anything the client needs from the scoring layer belongs here instead.
 */

/** The score at or above which a watch rule fires, and the feed highlights. */
export const DEFAULT_ALERT_THRESHOLD = 60;

/**
 * Every `NewsCatalyst` value, as plain strings.
 *
 * Duplicated from the Prisma enum on purpose — see the module note above: the
 * generated enum is a runtime value and cannot cross into the browser. The
 * filter bar and the watch-rule form both key off this list, so a new catalyst
 * has to be added here as well as in `schema.prisma`.
 */
export const NEWS_CATALYSTS = [
  'OFFERING',
  'SHELF',
  'REVERSE_SPLIT',
  'HALT',
  'RESUMPTION',
  'FDA',
  'MERGER',
  'CONTRACT',
  'EARNINGS',
  'INSIDER',
  'UPLISTING',
  'OTHER',
] as const;

export type NewsCatalystName = (typeof NEWS_CATALYSTS)[number];

/**
 * The Small caps / Large caps split, in USD of market cap.
 *
 * $2B is the conventional small-cap ceiling, and it is where this community's
 * names live: the screener had 3,741 of 5,838 capped listings under it on
 * 2026-12-01. Micro caps (< $300M) are a further badge inside "small", not a
 * third tab -- three tabs would split an already thin feed for little gain.
 *
 * Unknown cap counts as SMALL. The screener covers every Nasdaq/NYSE/AMEX
 * listing, so a symbol it has no cap for is OTC, a unit, a warrant or a fresh
 * IPO -- small-cap territory in practice, never a mega cap.
 */
export const SMALL_CAP_MAX = 2_000_000_000;
export const MICRO_CAP_MAX = 300_000_000;

export const CAP_SEGMENTS = ['small', 'large', 'all'] as const;
export type CapSegment = (typeof CAP_SEGMENTS)[number];

/** The feed opens on small caps: that is the trade this app exists for. */
export const DEFAULT_CAP_SEGMENT: CapSegment = 'small';

export function parseCapSegment(value: string | null | undefined): CapSegment {
  return CAP_SEGMENTS.includes(value as CapSegment)
    ? (value as CapSegment)
    : DEFAULT_CAP_SEGMENT;
}

export function isSmallCap(marketCap: number | null | undefined): boolean {
  return marketCap == null || marketCap < SMALL_CAP_MAX;
}

/** "$45M", "$1.2B", "$3.1T" -- the size a trader reads at a glance. */
export function formatMarketCap(marketCap: number | null | undefined): string | null {
  if (marketCap == null || !Number.isFinite(marketCap) || marketCap <= 0) return null;
  const units: [number, string][] = [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'K'],
  ];
  for (const [size, suffix] of units) {
    if (marketCap >= size) {
      const value = marketCap / size;
      return `$${value >= 100 ? Math.round(value) : value.toFixed(1).replace(/\.0$/, '')}${suffix}`;
    }
  }
  return `$${Math.round(marketCap)}`;
}
