import * as React from 'react';
import { useFetcher } from 'react-router';
import type { Quote } from '#/utils/quote-types';

/**
 * Prices for a set of tickers, seeded from the loader and refreshed every
 * `intervalMs` while the tab is visible. A hidden tab stops polling -- the
 * server cache makes polling cheap, but not free.
 */
export function useLiveQuotes(
  tickers: string[],
  initial: Record<string, Quote>,
  intervalMs = 30_000
): Record<string, Quote> {
  const fetcher = useFetcher<{ quotes: Record<string, Quote> }>();
  const [quotes, setQuotes] = React.useState(initial);
  const key = [...new Set(tickers)].sort().join(',');

  React.useEffect(() => setQuotes((q) => ({ ...q, ...initial })), [initial]);
  React.useEffect(() => {
    if (fetcher.data?.quotes) setQuotes((q) => ({ ...q, ...fetcher.data!.quotes }));
  }, [fetcher.data]);

  const load = fetcher.load;
  React.useEffect(() => {
    if (!key) return;
    const tick = () => {
      if (document.visibilityState === 'visible') load(`/resources/quotes?symbols=${encodeURIComponent(key)}`);
    };
    const timer = window.setInterval(tick, intervalMs);
    return () => window.clearInterval(timer);
  }, [key, load, intervalMs]);

  return quotes;
}
