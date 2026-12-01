import { SMALL_CAP_MAX } from './constants';
import type { NewsFeedItem } from './types';

/**
 * The News Desk's taste: which stories are worth posting into chat.
 *
 * Client-safe and pure on purpose -- the server enforces these, and the
 * staff review dialog prints the same numbers, so what staff read is what the
 * desk does. See desk.server.ts for the runtime.
 *
 * The design is a funnel, because no single number is good enough:
 *
 *   1. HARD REQUIREMENTS (`screenCandidate`) -- cheap, no network. A story
 *      failing one is not a candidate and leaves no trace.
 *   2. IS IT MOVING? -- the stock's price reaction since the headline, read
 *      from Nasdaq's intraday chart a few minutes later. This is the signal
 *      that separates "important on paper" from "people are trading it".
 *   3. TIER + LIMITS -- Main gets only the very top; everything else that
 *      cleared goes to the flash room; hourly caps and a per-ticker cooldown
 *      keep the desk from becoming a bot people mute.
 */

/** Catalysts worth a chat message. OTHER (most 8-Ks), EARNINGS and INSIDER are not. */
export const DESK_CATALYSTS = [
  'OFFERING',
  'SHELF',
  'REVERSE_SPLIT',
  'HALT',
  'FDA',
  'MERGER',
  'CONTRACT',
  'UPLISTING',
] as const;

/**
 * Halts worth announcing: news pending (T1/T2), additional info requested
 * (T12), regulatory (H10/H11). LUDP volatility pauses are deliberately NOT
 * here -- a busy small-cap morning prints dozens, and they resolve in five
 * minutes.
 */
export const DESK_HALT_REASONS = ['T1', 'T2', 'T12', 'H4', 'H9', 'H10', 'H11'];

export const DESK_RULES = {
  /** Minimum score to be a candidate at all, small caps. */
  minScoreSmall: 80,
  /** Large caps need more: their news rarely moves them the way it moves a $40M name. */
  minScoreLarge: 90,
  /** Main chat is the top tier only. */
  mainMinScore: 90,
  /** Older than this when first seen = backfill, not news. */
  maxAgeMs: 30 * 60_000,
  /** When to read the price after the headline. Last read decides. */
  checkDelaysMs: [3 * 60_000, 12 * 60_000],
  /** Price reaction since the headline that counts as "moving". */
  minMovePctSmall: 5,
  minMovePctLarge: 2,
  /** ...or a day move this big (a stock already running on the story). */
  minDayPctSmall: 15,
  /** Hourly caps, per tier, across all tickers. */
  maxMainPerHour: 4,
  maxFlashPerHour: 8,
  /** No second post about the same ticker inside this window. */
  tickerCooldownMs: 30 * 60_000,
} as const;

export type DeskTier = 'MAIN' | 'FLASH';

export type DeskScreen =
  | { ok: true; ticker: string; marketCap: number | null; large: boolean; isNewsHalt: boolean }
  | { ok: false; reason: string };

/**
 * Hard requirements. `isActiveSession` is injected so this stays pure and the
 * clock is testable.
 */
export function screenCandidate(
  item: NewsFeedItem,
  now: Date,
  isActiveSession: (now: Date) => boolean
): DeskScreen {
  if (item.tickers.length === 0) return { ok: false, reason: 'no ticker' };
  if (!(DESK_CATALYSTS as readonly string[]).includes(item.catalyst)) {
    return { ok: false, reason: `catalyst ${item.catalyst}` };
  }
  if (!isActiveSession(now)) return { ok: false, reason: 'outside 04:00–20:00 ET' };
  if (now.getTime() - new Date(item.publishedAt).getTime() > DESK_RULES.maxAgeMs) {
    return { ok: false, reason: 'too old' };
  }

  // The story's subject: the smallest company with a known cap. A small cap
  // partnering with a mega cap is a small-cap story.
  const capped = item.tickers
    .map((ticker) => ({ ticker, cap: item.marketCaps?.[ticker] ?? null }))
    .sort((a, b) => (a.cap ?? Infinity) - (b.cap ?? Infinity));
  const known = capped.find((row) => row.cap !== null);
  const subject = known ?? capped[0];
  const large = subject.cap !== null && subject.cap >= SMALL_CAP_MAX;

  const isNewsHalt =
    item.catalyst === 'HALT' && DESK_HALT_REASONS.includes((item.haltReason ?? '').toUpperCase());
  if (item.catalyst === 'HALT' && !isNewsHalt) {
    return { ok: false, reason: `halt ${item.haltReason ?? '?'} (volatility)` };
  }

  // A news halt on a small cap is the event itself -- it does not need to
  // clear the score bar (halts score ~70 by design).
  if (!(isNewsHalt && !large)) {
    const min = large ? DESK_RULES.minScoreLarge : DESK_RULES.minScoreSmall;
    if (item.score < min) return { ok: false, reason: `score ${item.score} < ${min}` };
  }

  return { ok: true, ticker: subject.ticker, marketCap: subject.cap, large, isNewsHalt };
}

export type MoveReading = {
  /** Percent change from the last trade before the headline to now. */
  movePct: number | null;
  /** Today's change vs the previous close. */
  dayPct: number | null;
  lastPrice: number | null;
};

/** Did the stock react? Null quote = we cannot tell. */
export function isMoving(reading: MoveReading | null, large: boolean): boolean | null {
  if (!reading || (reading.movePct === null && reading.dayPct === null)) return null;
  const minMove = large ? DESK_RULES.minMovePctLarge : DESK_RULES.minMovePctSmall;
  if (reading.movePct !== null && Math.abs(reading.movePct) >= minMove) return true;
  if (!large && reading.dayPct !== null && Math.abs(reading.dayPct) >= DESK_RULES.minDayPctSmall) {
    return true;
  }
  return false;
}

/**
 * Which room, if any. Main = top score AND confirmed moving (or a small-cap
 * news halt, which is a move by definition). Flash = everything else that
 * cleared the requirements and is moving -- or could not be priced (OTC,
 * quote outage) but scored high enough to be a candidate at all.
 */
export function chooseTier(
  item: NewsFeedItem,
  screen: Extract<DeskScreen, { ok: true }>,
  moving: boolean | null
): { tier: DeskTier | null; reason: string } {
  if (screen.isNewsHalt && !screen.large) {
    return { tier: 'MAIN', reason: `news halt ${item.haltReason}` };
  }
  if (moving === false) return { tier: null, reason: 'no price reaction' };
  if (moving === null) return { tier: 'FLASH', reason: 'no quote; score alone' };
  if (item.score >= DESK_RULES.mainMinScore) return { tier: 'MAIN', reason: 'top score and moving' };
  return { tier: 'FLASH', reason: 'moving' };
}

export function formatPct(pct: number | null | undefined): string | null {
  if (pct == null || !Number.isFinite(pct)) return null;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`;
}

/** One row of the staff review view. */
export type DeskDecisionView = {
  id: string;
  ticker: string;
  score: number;
  tier: string | null;
  outcome: string;
  reason: string;
  mode: string;
  movePct: number | null;
  dayPct: number | null;
  decidedAt: string;
  headline: string;
  url: string;
  catalyst: string;
  publishedAt: string;
};

/** Payload of /resources/news-desk. */
export type NewsDeskData = {
  mode: 'off' | 'shadow' | 'live';
  mainRoom: string;
  flashRoom: string | null;
  decisions: DeskDecisionView[];
};
