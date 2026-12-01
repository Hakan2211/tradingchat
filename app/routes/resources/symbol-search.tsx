// app/routes/resources/symbol-search.tsx
import type { LoaderFunctionArgs } from 'react-router';
import { prisma } from '#/utils/db.server';
import { requireUserId } from '#/utils/auth.server';
import type { SymbolSuggestion } from '#/utils/journal/types';

/**
 * Ticker autocomplete over SymbolUniverse (~10k listed symbols). Exact match
 * first, then symbols starting with the query, then company names containing
 * it -- so typing "LIDR" offers LIDR before LIDRW, and "lidar" finds it too.
 */
export async function loader({ request }: LoaderFunctionArgs) {
  await requireUserId(request);
  const q = (new URL(request.url).searchParams.get('q') ?? '').trim();
  if (!q || q.length > 20) return { results: [] as SymbolSuggestion[] };

  const upper = q.toUpperCase();
  const [bySymbol, byName] = await Promise.all([
    prisma.symbolUniverse.findMany({
      where: { ticker: { startsWith: upper } },
      select: { ticker: true, name: true, marketCap: true },
      orderBy: { ticker: 'asc' },
      take: 8,
    }),
    q.length >= 4
      ? prisma.symbolUniverse.findMany({
          where: { name: { contains: q } },
          select: { ticker: true, name: true, marketCap: true },
          take: 6,
        })
      : Promise.resolve([]),
  ]);

  const seen = new Set<string>();
  const results: SymbolSuggestion[] = [];
  for (const row of [...bySymbol.sort((a, b) => a.ticker.length - b.ticker.length), ...byName]) {
    if (seen.has(row.ticker)) continue;
    seen.add(row.ticker);
    results.push(row);
    if (results.length >= 8) break;
  }
  return { results };
}
