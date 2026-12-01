import type { Server } from 'socket.io';
import { prisma } from '../db.server';
import { formatMarketCap } from './constants';
import {
  chooseTier,
  DESK_RULES,
  formatPct,
  isMoving,
  screenCandidate,
  type DeskScreen,
  type DeskDecisionView,
  type DeskTier,
  type MoveReading,
} from './desk-rules';
import { fetchMove } from './quote.server';
import { isActiveSession } from './schedule';
import type { NewsFeedItem } from './types';

/**
 * The News Desk: posts the few stories that matter into chat.
 *
 *   NEWS_DESK_MODE        off (default) | shadow | live
 *   NEWS_DESK_MAIN_ROOM   room NAME for the top tier          (default "Main")
 *   NEWS_DESK_FLASH_ROOM  room NAME for the rest, e.g. "news-flash"
 *                         (unset = flash-tier stories are logged, not posted)
 *
 * SHADOW decides exactly as LIVE would -- same rules, same hourly caps, same
 * cooldowns -- and records WOULD_POST instead of posting. That log, reviewed
 * from the Desk view on /news, is how staff decide whether the desk has the
 * taste to be switched on. Flip to live only after a week of reading it.
 *
 * Runs in-process behind NEWS_INGEST_ENABLED, fed by the same broadcast hook
 * that fans items out to /news. Pending price checks are timers in memory: a
 * restart drops them, which costs at most the stories of the last 12 minutes
 * -- acceptable for a feature whose whole premise is freshness.
 */

export type DeskMode = 'off' | 'shadow' | 'live';

export function deskMode(): DeskMode {
  const mode = (process.env.NEWS_DESK_MODE ?? 'off').trim().toLowerCase();
  return mode === 'shadow' || mode === 'live' ? mode : 'off';
}

const BOT_EMAIL = 'news-desk@system.invalid';
const BOT_USERNAME = 'newsdesk';
const BOT_NAME = 'News Desk';

const CATALYST_WORDS: Record<string, string> = {
  OFFERING: 'Offering',
  SHELF: 'Shelf',
  REVERSE_SPLIT: 'Reverse split',
  HALT: 'HALTED',
  FDA: 'FDA',
  MERGER: 'M&A',
  CONTRACT: 'Contract',
  UPLISTING: 'Uplisting',
};

/** One line, because chat collapses newlines. `$TICKER` renders as a chip. */
export function formatDeskMessage(
  item: NewsFeedItem,
  screen: Extract<DeskScreen, { ok: true }>,
  reading: MoveReading | null
): string {
  const cap = formatMarketCap(screen.marketCap);
  const move = formatPct(reading?.movePct);
  const parts = [
    `${item.catalyst === 'HALT' ? '⛔' : '🚨'} $${screen.ticker}${cap ? ` (${cap})` : ''}`,
    `${CATALYST_WORDS[item.catalyst] ?? item.catalyst}${item.haltReason ? ` ${item.haltReason}` : ''}`,
    item.headline.length > 180 ? `${item.headline.slice(0, 177)}…` : item.headline,
    move ? `${move} since headline` : null,
    item.url,
  ].filter(Boolean);
  return parts.join(' · ');
}

export function startNewsDesk(io: Server): (items: NewsFeedItem[]) => void {
  const mode = deskMode();
  if (mode === 'off') {
    console.log('[news-desk] off (NEWS_DESK_MODE).');
    return () => {};
  }
  console.log(`[news-desk] ${mode} mode.`);

  /** Items already being watched or decided this process lifetime. */
  const seen = new Set<string>();
  /** Decisions run one at a time, so the hourly caps cannot race. */
  let queue: Promise<void> = Promise.resolve();

  function enqueue(task: () => Promise<void>) {
    queue = queue.then(task).catch((error) => console.warn('[news-desk] decision failed:', error));
  }

  return (items) => {
    const now = new Date();
    for (const item of items) {
      if (seen.has(item.id)) continue;
      const screen = screenCandidate(item, now, isActiveSession);
      if (!screen.ok) continue;
      seen.add(item.id);
      if (seen.size > 5000) seen.clear(); // a day's worth; DB unique is the real guard

      // A small-cap news halt IS the move. Decide now.
      if (screen.isNewsHalt && !screen.large) {
        enqueue(() => decide(io, mode, item, screen, null));
        continue;
      }

      // Otherwise read the price a few minutes after the headline. A positive
      // reading decides at once; otherwise the LAST check decides.
      const publishedAt = new Date(item.publishedAt).getTime();
      const delays = DESK_RULES.checkDelaysMs;
      let decided = false;
      delays.forEach((delay, index) => {
        const wait = Math.max(30_000, publishedAt + delay - Date.now());
        setTimeout(() => {
          if (decided) return;
          enqueue(async () => {
            if (decided) return;
            const reading = await fetchMove(screen.ticker, publishedAt);
            const moving = isMoving(reading, screen.large);
            const last = index === delays.length - 1;
            if (moving === true || last) {
              decided = true;
              await decide(io, mode, item, screen, reading);
            }
          });
        }, wait).unref?.();
      });
    }
  };
}

async function decide(
  io: Server,
  mode: Exclude<DeskMode, 'off'>,
  item: NewsFeedItem,
  screen: Extract<DeskScreen, { ok: true }>,
  reading: MoveReading | null
) {
  const already = await prisma.newsDeskDecision.findUnique({
    where: { newsItemId: item.id },
    select: { id: true },
  });
  if (already) return;

  const moving = isMoving(reading, screen.large);
  let { tier, reason } = chooseTier(item, screen, moving);

  if (tier) {
    const limit = await rateLimitReason(tier, screen.ticker);
    if (limit) {
      reason = limit;
      tier = null;
    }
  }

  const move = formatPct(reading?.movePct);
  const detail = [reason, move ? `${move} since headline` : null].filter(Boolean).join(' · ');

  const decision = await prisma.newsDeskDecision.create({
    data: {
      newsItemId: item.id,
      ticker: screen.ticker,
      score: item.score,
      tier,
      outcome: tier ? (mode === 'live' ? 'POSTED' : 'WOULD_POST') : 'SKIPPED',
      reason: detail,
      mode,
      movePct: reading?.movePct ?? null,
      dayPct: reading?.dayPct ?? null,
    },
  });

  console.log(
    `[news-desk] ${decision.outcome}${tier ? ` ${tier}` : ''} $${screen.ticker} (${detail}) — ${item.headline.slice(0, 80)}`
  );

  if (mode !== 'live' || !tier) return;
  try {
    const messageId = await postToRoom(io, tier, formatDeskMessage(item, screen, reading));
    if (messageId) {
      await prisma.newsDeskDecision.update({ where: { id: decision.id }, data: { messageId } });
    } else {
      await prisma.newsDeskDecision.update({
        where: { id: decision.id },
        data: { outcome: 'SKIPPED', reason: `${detail} · no ${tier} room configured` },
      });
    }
  } catch (error) {
    console.warn('[news-desk] post failed:', error);
  }
}

/** Hourly cap per tier, and one post per ticker per cooldown. Shadow counts too. */
async function rateLimitReason(tier: DeskTier, ticker: string): Promise<string | null> {
  const posted = { in: ['POSTED', 'WOULD_POST'] };
  const recentTicker = await prisma.newsDeskDecision.count({
    where: {
      ticker,
      outcome: posted,
      decidedAt: { gte: new Date(Date.now() - DESK_RULES.tickerCooldownMs) },
    },
  });
  if (recentTicker > 0) return `cooldown: $${ticker} posted in the last 30 min`;

  const lastHour = await prisma.newsDeskDecision.count({
    where: { tier, outcome: posted, decidedAt: { gte: new Date(Date.now() - 60 * 60_000) } },
  });
  const cap = tier === 'MAIN' ? DESK_RULES.maxMainPerHour : DESK_RULES.maxFlashPerHour;
  if (lastHour >= cap) return `hourly cap: ${cap} ${tier.toLowerCase()} posts`;
  return null;
}

function roomNameFor(tier: DeskTier): string | null {
  if (tier === 'MAIN') return process.env.NEWS_DESK_MAIN_ROOM?.trim() || 'Main';
  return process.env.NEWS_DESK_FLASH_ROOM?.trim() || null;
}

async function deskBotUserId(): Promise<string> {
  const user = await prisma.user.upsert({
    where: { email: BOT_EMAIL },
    update: {},
    // No Password row: the account cannot be signed into.
    create: { email: BOT_EMAIL, username: BOT_USERNAME, name: BOT_NAME },
    select: { id: true },
  });
  return user.id;
}

/**
 * Post as the News Desk user, through the same events a member's message
 * uses (`newMessage`, then `notification` + unread counts for members not in
 * the room), so the chat UI needs no special case. Returns the message id, or
 * null when no room is configured for the tier.
 */
async function postToRoom(io: Server, tier: DeskTier, content: string): Promise<string | null> {
  const roomName = roomNameFor(tier);
  if (!roomName) return null;
  const room = await prisma.room.findUnique({
    where: { name: roomName },
    select: { id: true, members: { select: { id: true } } },
  });
  if (!room) {
    console.warn(`[news-desk] room "${roomName}" not found.`);
    return null;
  }
  const userId = await deskBotUserId();

  const message = await prisma.message.create({
    data: { content: content.slice(0, 1000), roomId: room.id, userId },
    select: {
      id: true,
      content: true,
      createdAt: true,
      roomId: true,
      isDeleted: true,
      image: { select: { id: true, altText: true } },
      user: { select: { id: true, name: true, username: true, image: { select: { id: true } } } },
      replyTo: {
        select: {
          content: true,
          user: { select: { name: true } },
          createdAt: true,
          image: { select: { id: true, altText: true } },
        },
      },
      bookmarks: true,
    },
  });
  io.to(room.id).emit('newMessage', message);

  const inRoom = new Set(
    (await io.in(room.id).fetchSockets()).map((socket) => socket.handshake.auth.userId as string)
  );
  for (const member of room.members) {
    if (member.id === userId || inRoom.has(member.id)) continue;
    const unread = await prisma.unreadMessage.upsert({
      where: { userId_roomId: { userId: member.id, roomId: room.id } },
      create: { userId: member.id, roomId: room.id, count: 1 },
      update: { count: { increment: 1 } },
      select: { count: true },
    });
    io.to(`user:${member.id}`).emit('notification', {
      roomId: room.id,
      unreadCount: unread.count,
      sender: { name: BOT_NAME },
    });
  }
  return message.id;
}

/** For the staff review view. */
export async function getDeskDecisions(limit = 150): Promise<DeskDecisionView[]> {
  const rows = await prisma.newsDeskDecision.findMany({
    orderBy: { decidedAt: 'desc' },
    take: limit,
    include: { newsItem: { select: { headline: true, url: true, catalyst: true, publishedAt: true } } },
  });
  return rows.map((row) => ({
    id: row.id,
    ticker: row.ticker,
    score: row.score,
    tier: row.tier,
    outcome: row.outcome,
    reason: row.reason,
    mode: row.mode,
    movePct: row.movePct,
    dayPct: row.dayPct,
    decidedAt: row.decidedAt.toISOString(),
    headline: row.newsItem.headline,
    url: row.newsItem.url,
    catalyst: row.newsItem.catalyst,
    publishedAt: row.newsItem.publishedAt.toISOString(),
  }));
}
