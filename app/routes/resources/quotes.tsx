// app/routes/resources/quotes.tsx
import type { LoaderFunctionArgs } from 'react-router';
import { requireUserId } from '#/utils/auth.server';
import { getQuotes } from '#/utils/quotes.server';

/**
 * GET /resources/quotes?symbols=AUUD,OSS -- the polling endpoint Themes and
 * the Scanner refresh prices from. Cached server-side (quotes.server.ts), so
 * many open tabs cost one upstream request per symbol per 20 seconds.
 */
export async function loader({ request }: LoaderFunctionArgs) {
  await requireUserId(request);
  const symbols = (new URL(request.url).searchParams.get('symbols') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return { quotes: await getQuotes(symbols) };
}
