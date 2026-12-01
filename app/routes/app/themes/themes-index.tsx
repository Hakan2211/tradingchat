// app/routes/app/themes/themes-index.tsx
import { type LoaderFunctionArgs } from 'react-router';
import { useLoaderData } from 'react-router';
import { requireUserId } from '#/utils/auth.server';
import { prisma } from '#/utils/db.server';
import { getQuotes } from '#/utils/quotes.server';
import { getLatestHeadlines } from '#/utils/news.server';
import { ThemesBoard } from '#/components/themes/themes-board';

/**
 * Themes & sympathy plays. The curated data (themes, their tickers, the
 * float/notes staff type in) comes from the database as before; live price,
 * % today, volume, market cap and the latest headline are joined on here so
 * a theme reads as "what is moving inside it right now".
 */
export async function loader({ request }: LoaderFunctionArgs) {
  const userId = await requireUserId(request);

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { id: true, roles: { select: { name: true } } },
  });
  const canEdit = user.roles.some((r) => r.name === 'admin' || r.name === 'moderator');

  const themes = await prisma.theme.findMany({
    orderBy: [{ status: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }],
    include: {
      _count: { select: { tickers: true } },
      tickers: {
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        include: { addedBy: { select: { id: true, name: true, username: true } } },
      },
    },
  });

  const symbols = [...new Set(themes.flatMap((t) => t.tickers.map((x) => x.ticker.toUpperCase())))];
  const [quotes, headlines, universe] = await Promise.all([
    getQuotes(themes.filter((t) => t.status === 'ACTIVE').flatMap((t) => t.tickers.map((x) => x.ticker))),
    getLatestHeadlines(symbols),
    prisma.symbolUniverse.findMany({
      where: { ticker: { in: symbols } },
      select: { ticker: true, name: true, marketCap: true },
    }),
  ]);

  return {
    themes,
    canEdit,
    quotes,
    headlines,
    companies: Object.fromEntries(universe.map((u) => [u.ticker, { name: u.name, marketCap: u.marketCap }])),
  };
}

export default function ThemesIndexPage() {
  const data = useLoaderData<typeof loader>();
  return <ThemesBoard {...data} />;
}
