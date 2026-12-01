// app/routes/app/scanner/scanner-index.tsx
import { type LoaderFunctionArgs } from 'react-router';
import { useLoaderData } from 'react-router';
import { requireUserId } from '#/utils/auth.server';
import { prisma } from '#/utils/db.server';
import { getQuotes } from '#/utils/quotes.server';
import { getLatestHeadlines } from '#/utils/news.server';
import { etDayKey } from '#/utils/journal/stats';
import { ScannerBoard } from '#/components/scanner/scanner-board';

/**
 * The Scanner: the community's daily watchlist of setups.
 *
 * `?date=YYYY-MM-DD` picks the day (default: today, ET). `targetDate` is stored
 * as UTC midnight of a calendar day, so a day key is its ISO date -- NOT its
 * ET rendering, which would shift every entry to the evening before.
 *
 * Live price, market cap and the latest headline are joined on for the
 * selected day's tickers only.
 */
export async function loader({ request }: LoaderFunctionArgs) {
  const userId = await requireUserId(request);
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { roles: { select: { name: true } } },
  });
  const canEdit = user.roles.some((r) => r.name === 'admin' || r.name === 'moderator');

  const requested = new URL(request.url).searchParams.get('date');
  const today = etDayKey(new Date());
  const day = requested && /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : today;

  const rows = await prisma.scannerEntry.findMany({
    orderBy: [{ targetDate: 'desc' }, { createdAt: 'asc' }],
    include: {
      createdBy: { select: { id: true, name: true, username: true, image: { select: { id: true } } } },
    },
  });
  // Serialised explicitly: the client components type dates as ISO strings.
  const entries = rows.map((e) => ({
    ...e,
    targetDate: e.targetDate.toISOString(),
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
  }));

  const dayTickers = [...new Set(entries.filter((e) => e.targetDate.slice(0, 10) === day).map((e) => e.ticker.toUpperCase()))];
  const [quotes, headlines, universe] = await Promise.all([
    getQuotes(dayTickers),
    getLatestHeadlines(dayTickers),
    prisma.symbolUniverse.findMany({
      where: { ticker: { in: dayTickers } },
      select: { ticker: true, marketCap: true },
    }),
  ]);

  return {
    entries,
    day,
    today,
    canEdit,
    quotes,
    headlines,
    caps: Object.fromEntries(universe.map((u) => [u.ticker, u.marketCap])),
  };
}

export default function ScannerIndexPage() {
  const data = useLoaderData<typeof loader>();
  return <ScannerBoard {...data} />;
}
