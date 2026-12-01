import { TRADING_TIME_ZONE } from '../trading-time';

/**
 * Journal statistics. Client-safe and pure: the page loads a trader's trades
 * once and every number on it -- KPIs, equity curve, daily calendar, insights
 * -- is derived here, so switching the range is instant and the maths lives in
 * one place instead of in JSX.
 */

export type JournalTrade = {
  id: string;
  ticker: string;
  direction: 'LONG' | 'SHORT';
  outcome: 'WIN' | 'LOSS' | 'BREAKEVEN';
  tradeDate: string;
  entryPrice: number | null;
  exitPrice: number | null;
  positionSize: number | null;
  pnl: number | null;
  emotionalState: string | null;
  setups: string[];
  mistakes: string[];
  otherTags: string[];
  imageId: string | null;
  marketCap: number | null;
};

export const RANGES = ['week', 'month', 'ytd', 'all'] as const;
export type JournalRange = (typeof RANGES)[number];

export function parseRange(value: string | null): JournalRange {
  return RANGES.includes(value as JournalRange) ? (value as JournalRange) : 'month';
}

/** Calendar parts of a date on the trading clock. */
const etParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: TRADING_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function etDayKey(iso: string | Date): string {
  const parts = Object.fromEntries(
    etParts.formatToParts(new Date(iso)).map((p) => [p.type, p.value])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function etMinutes(iso: string): number {
  const parts = Object.fromEntries(etParts.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return (Number(parts.hour) % 24) * 60 + Number(parts.minute);
}

/** [start, end) of a range, as ET day keys. `all` has no bounds. */
export function rangeBounds(range: JournalRange, now = new Date()): { from: string | null; to: string | null } {
  if (range === 'all') return { from: null, to: null };
  const today = etDayKey(now);
  const [y, m, d] = today.split('-').map(Number);
  if (range === 'ytd') return { from: `${y}-01-01`, to: null };
  if (range === 'month') return { from: `${y}-${String(m).padStart(2, '0')}-01`, to: null };
  // week: Monday..today
  const date = new Date(Date.UTC(y, m - 1, d));
  const weekday = (date.getUTCDay() + 6) % 7; // Monday = 0
  date.setUTCDate(date.getUTCDate() - weekday);
  return { from: date.toISOString().slice(0, 10), to: null };
}

export function inRange(trade: JournalTrade, range: JournalRange, now = new Date()): boolean {
  const { from } = rangeBounds(range, now);
  return from === null || etDayKey(trade.tradeDate) >= from;
}

/**
 * P&L in dollars. The stored value wins (a trader may net out fees); without
 * one it is derived from entry, exit and size.
 */
export function tradePnl(trade: Pick<JournalTrade, 'pnl' | 'entryPrice' | 'exitPrice' | 'positionSize' | 'direction'>): number | null {
  if (trade.pnl != null) return trade.pnl;
  return computePnl(trade.direction, trade.entryPrice, trade.exitPrice, trade.positionSize);
}

export function computePnl(
  direction: 'LONG' | 'SHORT',
  entry: number | null | undefined,
  exit: number | null | undefined,
  size: number | null | undefined
): number | null {
  if (entry == null || exit == null || size == null) return null;
  const perShare = direction === 'LONG' ? exit - entry : entry - exit;
  return Math.round(perShare * size * 100) / 100;
}

/** Percent move captured, signed by direction. */
export function tradePnlPct(trade: Pick<JournalTrade, 'entryPrice' | 'exitPrice' | 'direction'>): number | null {
  const { entryPrice: entry, exitPrice: exit } = trade;
  if (entry == null || exit == null || entry === 0) return null;
  const pct = ((exit - entry) / entry) * 100;
  return trade.direction === 'LONG' ? pct : -pct;
}

/** Outcome from P&L, so the quick form needs one fewer decision. */
export function outcomeFromPnl(pnl: number | null): 'WIN' | 'LOSS' | 'BREAKEVEN' | null {
  if (pnl == null) return null;
  if (Math.abs(pnl) < 0.01) return 'BREAKEVEN';
  return pnl > 0 ? 'WIN' : 'LOSS';
}

export type JournalStats = {
  count: number;
  netPnl: number;
  wins: number;
  losses: number;
  winRate: number | null;
  grossWin: number;
  grossLoss: number;
  profitFactor: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  expectancy: number | null;
};

export function computeStats(trades: JournalTrade[]): JournalStats {
  let netPnl = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let wins = 0;
  let losses = 0;
  for (const trade of trades) {
    const pnl = tradePnl(trade) ?? 0;
    netPnl += pnl;
    if (pnl > 0) {
      grossWin += pnl;
      wins++;
    } else if (pnl < 0) {
      grossLoss += -pnl;
      losses++;
    }
  }
  const count = trades.length;
  return {
    count,
    netPnl,
    wins,
    losses,
    winRate: count ? (wins / count) * 100 : null,
    grossWin,
    grossLoss,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : null,
    avgWin: wins ? grossWin / wins : null,
    avgLoss: losses ? grossLoss / losses : null,
    expectancy: count ? netPnl / count : null,
  };
}

/** Cumulative P&L by trade date, oldest first, one point per day. */
export function equityCurve(trades: JournalTrade[]): { day: string; equity: number }[] {
  const byDay = dailyPnl(trades);
  let equity = 0;
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, { pnl }]) => {
      equity += pnl;
      return { day, equity: Math.round(equity * 100) / 100 };
    });
}

export function dailyPnl(trades: JournalTrade[]): Map<string, { pnl: number; count: number }> {
  const map = new Map<string, { pnl: number; count: number }>();
  for (const trade of trades) {
    const key = etDayKey(trade.tradeDate);
    const row = map.get(key) ?? { pnl: 0, count: 0 };
    row.pnl += tradePnl(trade) ?? 0;
    row.count++;
    map.set(key, row);
  }
  return map;
}

export type Bucket = { label: string; pnl: number; count: number; share: number };

/** P&L grouped by a key; share = this bucket's P&L as % of gross absolute P&L. */
function bucketBy(trades: JournalTrade[], keys: (t: JournalTrade) => string[]): Bucket[] {
  const map = new Map<string, { pnl: number; count: number }>();
  for (const trade of trades) {
    const pnl = tradePnl(trade) ?? 0;
    for (const key of keys(trade)) {
      const row = map.get(key) ?? { pnl: 0, count: 0 };
      row.pnl += pnl;
      row.count++;
      map.set(key, row);
    }
  }
  const total = [...map.values()].reduce((sum, row) => sum + Math.abs(row.pnl), 0) || 1;
  return [...map.entries()]
    .map(([label, row]) => ({ label, ...row, share: (row.pnl / total) * 100 }))
    .sort((a, b) => b.pnl - a.pnl);
}

export function pnlBySetup(trades: JournalTrade[]): Bucket[] {
  return bucketBy(trades, (t) => (t.setups.length ? t.setups : []));
}

/** Mistakes, costliest first. Only losing P&L counts against a mistake. */
export function costlyMistakes(trades: JournalTrade[]): Bucket[] {
  return bucketBy(trades, (t) => t.mistakes).sort((a, b) => a.pnl - b.pnl);
}

const SESSION_SLOTS: [number, number, string][] = [
  [4 * 60, 9 * 60 + 30, 'Pre-market'],
  [9 * 60 + 30, 10 * 60, '09:30 – 10:00'],
  [10 * 60, 11 * 60, '10:00 – 11:00'],
  [11 * 60, 13 * 60, '11:00 – 13:00'],
  [13 * 60, 15 * 60, '13:00 – 15:00'],
  [15 * 60, 16 * 60, '15:00 – 16:00'],
  [16 * 60, 20 * 60, 'After hours'],
];

/**
 * P&L by time of day (ET). Trades logged at exactly midnight carry no time and
 * are left out -- they would all pile into one fake bucket.
 */
export function pnlByTimeOfDay(trades: JournalTrade[]): Bucket[] {
  const timed = trades.filter((t) => etMinutes(t.tradeDate) !== 0);
  const order = new Map(SESSION_SLOTS.map(([, , label], i) => [label, i]));
  return bucketBy(timed, (t) => {
    const minutes = etMinutes(t.tradeDate);
    const slot = SESSION_SLOTS.find(([from, to]) => minutes >= from && minutes < to);
    return slot ? [slot[2]] : [];
  }).sort((a, b) => (order.get(a.label) ?? 0) - (order.get(b.label) ?? 0));
}

/** Suggested tags for the quick form; a trader's own tags are merged in. */
export const DEFAULT_SETUPS = ['Breakout', 'Dip Buy', 'News / PR', 'Momentum', 'Fade', 'Weak Open', 'Gap & Go', 'Inside Bar'];
export const DEFAULT_MISTAKES = ['Chased', 'Oversized', 'No plan', 'Held too long', 'Cut winner early', 'FOMO'];
export const EMOTIONAL_STATES = ['Calm / Focused', 'Confident', 'Anxious', 'FOMO', 'Frustrated', 'Tired', 'Revenge'];

export function money(value: number | null | undefined, opts: { sign?: boolean } = {}): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const text = abs >= 1000 ? abs.toLocaleString('en-US', { maximumFractionDigits: 0 }) : abs.toFixed(abs % 1 ? 2 : 0);
  const sign = value < 0 ? '-' : opts.sign && value > 0 ? '+' : '';
  return `${sign}$${text}`;
}

export function pct(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}%`;
}
