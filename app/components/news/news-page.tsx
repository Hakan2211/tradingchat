import * as React from 'react';
import { useFetcher, useSearchParams } from 'react-router';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowUp, ArrowUpRight, Bell, Filter, Layers, Loader2, Megaphone, Radar, RotateCcw, Sparkles, XCircle } from 'lucide-react';
import { useSocketContext } from '#/routes/layouts/app-layout';
import type { FiredAlert, NewsFeedItem } from '#/utils/news/types';
import { TRADING_TIME_ZONE } from '#/utils/trading-time';
import type { CapSegment } from '#/utils/news/constants';
import { activeFilterCount, matchesFeedFilters, readFeedFilters } from '#/utils/news/feed-filters';
import type { NewsWatchRule } from '#/utils/news/watch';
import { Sheet, SheetContent, SheetTitle } from '#/components/ui/sheet';
import { cn } from '#/lib/utils';
import { NewsAlertsDialog } from './news-alerts-dialog';
import { NewsDeskDialog } from './news-desk-dialog';
import { NewsCurateDialog, type CurateMode, type CurateTheme } from './news-curate-dialog';
import { CatalystBadge, ScorePill, SourceBadge, TickerChip } from './news-badges';
import { NewsToolbar } from './news-toolbar';
import { NewsTickerPanel } from './news-ticker-panel';

type Source = { key: string; name: string; tier: string | null; kind: string };

/** HH:MM ET on the row -- the day lives in the group header above it. */
const timeFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TRADING_TIME_ZONE,
  hour12: false,
  hour: '2-digit',
  minute: '2-digit',
});
/** YYYY-MM-DD in ET, for grouping. en-CA formats dates that way. */
const dayKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TRADING_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const dayLabelFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TRADING_TIME_ZONE,
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

function dayLabel(dayKey: string, sample: Date): string {
  const today = dayKeyFormatter.format(new Date());
  const yesterday = dayKeyFormatter.format(new Date(Date.now() - 86_400_000));
  const date = dayLabelFormatter.format(sample);
  if (dayKey === today) return `Today · ${date}`;
  if (dayKey === yesterday) return `Yesterday · ${date}`;
  return date;
}

type Row = { kind: 'day'; key: string; label: string } | { kind: 'item'; item: NewsFeedItem; index: number };

/** How long a freshly pushed story keeps its arrival highlight. */
const FRESH_MS = 6_000;
/** Within this many px of the top, live stories drop straight in. */
const AT_TOP_PX = 48;

function useMinWidth(px: number): boolean {
  const [matches, setMatches] = React.useState(false);
  React.useEffect(() => {
    const query = window.matchMedia(`(min-width: ${px}px)`);
    const update = () => setMatches(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [px]);
  return matches;
}

export function NewsPage({
  initialItems,
  initialCursor,
  sources,
  alertThreshold,
  watches,
  canCurate,
  themes,
  initialAlerts,
  initialUnread,
}: {
  initialItems: NewsFeedItem[];
  initialCursor: string | null;
  sources: Source[];
  alertThreshold: number;
  watches: NewsWatchRule[];
  /**
   * Whether to offer Send-to-Scanner / Add-to-Theme. Staff only, because the
   * scanner and the themes are one shared, curated set for the whole community
   * -- not a per-user watchlist. The resource routes enforce this themselves;
   * this only decides whether to show a button that would 403.
   */
  canCurate: boolean;
  themes: CurateTheme[];
  /**
   * Alerts that already fired for this member, newest first, and how many are
   * unread. These arrive with the page rather than over the socket because the
   * socket only carries what fires while connected — and the whole point of
   * persisting alerts is the ones that fired while nothing was open.
   */
  initialAlerts: FiredAlert[];
  initialUnread: number;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { socket } = useSocketContext();
  const filters = React.useMemo(() => readFeedFilters(searchParams), [searchParams]);
  const filtersRef = React.useRef(filters);
  filtersRef.current = filters;

  const [items, setItems] = React.useState(initialItems);
  const itemsRef = React.useRef(items);
  itemsRef.current = items;
  const [cursor, setCursor] = React.useState(initialCursor);
  /** Live stories held back while the reader is scrolled down. */
  const [pending, setPending] = React.useState<NewsFeedItem[]>([]);
  const [fresh, setFresh] = React.useState<Set<string>>(() => new Set());
  const [connected, setConnected] = React.useState(Boolean(socket?.connected));
  const [alertsOpen, setAlertsOpen] = React.useState(false);
  const [deskOpen, setDeskOpen] = React.useState(false);
  const [curating, setCurating] = React.useState<{ mode: CurateMode; item: NewsFeedItem } | null>(null);
  const [selected, setSelected] = React.useState<{ item: NewsFeedItem; ticker: string } | null>(null);
  const [cursorIndex, setCursorIndex] = React.useState<number | null>(null);
  const [alerts, setAlerts] = React.useState(initialAlerts);
  const [unread, setUnread] = React.useState(initialUnread);
  const loadMore = useFetcher<{ items: NewsFeedItem[]; nextCursor: string | null }>();
  const wide = useMinWidth(1280);
  const tablet = useMinWidth(768);

  const scrollRef = React.useRef<HTMLDivElement>(null);
  const searchRef = React.useRef<HTMLInputElement>(null);

  // A filter change re-runs the loader, which hands back a fresh first page.
  React.useEffect(() => {
    setItems(initialItems);
    setCursor(initialCursor);
    setPending([]);
    setCursorIndex(null);
    scrollRef.current?.scrollTo({ top: 0 });
  }, [initialItems, initialCursor]);

  React.useEffect(() => {
    if (!socket) return;
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    setConnected(socket.connected);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, [socket]);

  const markFresh = React.useCallback((ids: string[]) => {
    setFresh((current) => new Set([...current, ...ids]));
    window.setTimeout(() => {
      setFresh((current) => {
        const next = new Set(current);
        for (const id of ids) next.delete(id);
        return next;
      });
    }, FRESH_MS);
  }, []);

  // Live push. Keyed by id so a halt that gains its resumption time REPLACES
  // its row instead of appearing twice. Filtered against the CURRENT view --
  // the socket sends everything to everyone, and a large-cap story must not
  // land in the Small caps tab. A reader scrolled down keeps their place: new
  // stories wait behind the "N new" button instead of shoving the list.
  React.useEffect(() => {
    if (!socket) return;
    const onItem = (incoming: NewsFeedItem) => {
      // Decide from the ref, not inside a state updater: React runs updaters
      // later, so a flag set in one is still false when read here.
      if (itemsRef.current.some((item) => item.id === incoming.id)) {
        setItems((current) => current.map((item) => (item.id === incoming.id ? incoming : item)));
        return;
      }
      if (!matchesFeedFilters(incoming, filtersRef.current)) return;

      const atTop = (scrollRef.current?.scrollTop ?? 0) < AT_TOP_PX;
      if (atTop) {
        setItems((current) =>
          current.some((item) => item.id === incoming.id) ? current : [incoming, ...current]
        );
        markFresh([incoming.id]);
      } else {
        setPending((current) =>
          current.some((item) => item.id === incoming.id) ? current : [incoming, ...current]
        );
      }
    };
    socket.on('news.item', onItem);
    return () => {
      socket.off('news.item', onItem);
    };
  }, [socket, markFresh]);

  const showPending = React.useCallback(() => {
    setPending((held) => {
      if (held.length) {
        setItems((current) => {
          const seen = new Set(current.map((item) => item.id));
          return [...held.filter((item) => !seen.has(item.id)), ...current];
        });
        markFresh(held.map((item) => item.id));
      }
      return [];
    });
    scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [markFresh]);

  // Alert ids already on screen. The server records one alert per item per
  // member, so a duplicate can only come from a redelivery — but the badge
  // counts, and a redelivered alert that incremented it would leave the member
  // hunting for an unread row that is not there.
  const seenAlertsRef = React.useRef<Set<string>>(new Set(initialAlerts.map((alert) => alert.id)));

  React.useEffect(() => {
    setAlerts(initialAlerts);
    setUnread(initialUnread);
    seenAlertsRef.current = new Set(initialAlerts.map((alert) => alert.id));
  }, [initialAlerts, initialUnread]);

  // The toast itself is fired by `useNewsAlerts` up in the layout; this only
  // keeps the badge and the history list honest without a round trip.
  React.useEffect(() => {
    if (!socket) return;
    const onAlert = (alert: FiredAlert) => {
      if (seenAlertsRef.current.has(alert.id)) return;
      seenAlertsRef.current.add(alert.id);
      setAlerts((current) => [alert, ...current]);
      setUnread((count) => count + 1);
    };
    socket.on('news.alert', onAlert);
    return () => {
      socket.off('news.alert', onAlert);
    };
  }, [socket]);

  React.useEffect(() => {
    if (!loadMore.data) return;
    setItems((current) => {
      const seen = new Set(current.map((item) => item.id));
      return [...current, ...loadMore.data!.items.filter((i) => !seen.has(i.id))];
    });
    setCursor(loadMore.data.nextCursor);
  }, [loadMore.data]);

  // Day headers interleaved with stories, so "07:15" never needs a date.
  const rows = React.useMemo<Row[]>(() => {
    const out: Row[] = [];
    let lastDay = '';
    items.forEach((item, index) => {
      const published = new Date(item.publishedAt);
      const key = dayKeyFormatter.format(published);
      if (key !== lastDay) {
        out.push({ kind: 'day', key, label: dayLabel(key, published) });
        lastDay = key;
      }
      out.push({ kind: 'item', item, index });
    });
    return out;
  }, [items]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => (rows[index]?.kind === 'day' ? 44 : 66),
    overscan: 12,
    getItemKey: (index) => {
      const row = rows[index];
      return row.kind === 'day' ? `day:${row.key}` : row.item.id;
    },
  });

  // Infinite scroll: fetch the next page as the last rows come into view.
  const virtualItems = virtualizer.getVirtualItems();
  React.useEffect(() => {
    const last = virtualItems[virtualItems.length - 1];
    if (!last || !cursor || loadMore.state !== 'idle') return;
    if (last.index >= rows.length - 10) {
      const params = new URLSearchParams(searchParams);
      params.set('cursor', cursor);
      loadMore.load(`/news?index&${params.toString()}`);
    }
  }, [virtualItems, cursor, rows.length, loadMore, searchParams]);

  // Scrolling back to the top releases whatever was held.
  const onScroll = React.useCallback(() => {
    if (pending.length && (scrollRef.current?.scrollTop ?? 0) < AT_TOP_PX) showPending();
  }, [pending.length, showPending]);

  // --- URL filter helpers ---------------------------------------------------

  const updateParams = React.useCallback(
    (mutate: (params: URLSearchParams) => void) => {
      const params = new URLSearchParams(searchParams);
      mutate(params);
      params.delete('cursor');
      setSearchParams(params, { preventScrollReset: true, replace: true });
    },
    [searchParams, setSearchParams]
  );

  const queryTimer = React.useRef<number | undefined>(undefined);
  const onQuery = (value: string) => {
    window.clearTimeout(queryTimer.current);
    queryTimer.current = window.setTimeout(() => {
      updateParams((params) => {
        params.delete('ticker'); // the old name for this param
        if (value) params.set('q', value);
        else params.delete('q');
      });
    }, 250);
  };

  const onCap = (cap: CapSegment) =>
    updateParams((params) => params.set('cap', cap));

  const onToggle = (key: 'catalyst' | 'source', value: string) =>
    updateParams((params) => {
      const current = params.getAll(key);
      params.delete(key);
      const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
      for (const v of next) params.append(key, v);
    });

  const onSetMany = (key: 'catalyst' | 'source', values: string[]) =>
    updateParams((params) => {
      params.delete(key);
      for (const v of values) params.append(key, v);
    });

  const onMinScore = (score: number) =>
    updateParams((params) => (score ? params.set('minScore', String(score)) : params.delete('minScore')));

  const onAnyTicker = (showAll: boolean) =>
    updateParams((params) => (showAll ? params.set('anyTicker', '1') : params.delete('anyTicker')));

  const onReset = () => {
    if (searchRef.current) searchRef.current.value = '';
    updateParams((params) => {
      for (const key of ['q', 'ticker', 'catalyst', 'source', 'minScore', 'anyTicker']) params.delete(key);
    });
  };

  // --- Selection & keyboard -------------------------------------------------

  const openTicker = React.useCallback((item: NewsFeedItem, ticker?: string) => {
    const symbol = ticker ?? item.tickers[0];
    if (!symbol) return;
    setSelected({ item, ticker: symbol });
  }, []);

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (event.key === 'Escape') {
        // An open popover or dialog owns this Escape; let it close alone.
        if (document.querySelector('[data-radix-popper-content-wrapper], [role="dialog"]')) return;
        if (typing) (target as HTMLInputElement).blur();
        else setSelected(null);
        return;
      }
      if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (alertsOpen || curating || deskOpen) return;

      if (event.key === '/') {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (event.key === 'j' || event.key === 'k') {
        event.preventDefault();
        const next =
          cursorIndex === null
            ? 0
            : Math.max(0, Math.min(items.length - 1, cursorIndex + (event.key === 'j' ? 1 : -1)));
        setCursorIndex(next);
        const rowIndex = rows.findIndex((row) => row.kind === 'item' && row.index === next);
        if (rowIndex >= 0) virtualizer.scrollToIndex(rowIndex, { align: 'auto' });
        // With the panel open, j/k walks the panel along with the cursor.
        const item = items[next];
        if (item && selected) openTicker(item);
        return;
      }
      const focused = cursorIndex !== null ? items[cursorIndex] : null;
      if (!focused) return;
      if (event.key === 'Enter') {
        event.preventDefault();
        openTicker(focused);
      } else if (event.key === 'o') {
        window.open(focused.url, '_blank', 'noopener,noreferrer');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [items, rows, cursorIndex, selected, openTicker, virtualizer, alertsOpen, curating, deskOpen]);

  const activeWatchCount = watches.filter((watch) => watch.enabled).length;

  const panel = selected ? (
    <NewsTickerPanel
      key={selected.ticker}
      ticker={selected.ticker}
      canCurate={canCurate}
      onClose={() => setSelected(null)}
      onViewAllNews={(ticker) => {
        if (searchRef.current) searchRef.current.value = ticker;
        updateParams((params) => {
          params.delete('ticker');
          params.set('q', ticker);
          // A member asking for every story on a ticker means every one.
          params.set('cap', 'all');
        });
      }}
      onCurate={(mode, ticker) =>
        setCurating({
          mode,
          // The dialog defaults to the story's first ticker; put the one the
          // panel is about first.
          item: {
            ...selected.item,
            tickers: [ticker, ...selected.item.tickers.filter((t) => t !== ticker)],
          },
        })
      }
    />
  ) : null;

  const newStoriesPill =
    pending.length > 0 ? (
      <button
        type="button"
        onClick={showPending}
        className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/70 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-700 shadow-sm backdrop-blur transition hover:bg-emerald-500/20 dark:text-emerald-300"
      >
        <ArrowUp className="size-3.5" />
        {pending.length} new {pending.length === 1 ? 'story' : 'stories'}
      </button>
    ) : null;

  return (
    // `bg-card`/`text-card-foreground`, NOT `bg-background`/`text-foreground`.
    // In this app's dark theme those two tokens are both near-white
    // (app.css defines --background as a light cream under .dark), so the
    // obvious pairing renders white text on a white panel. The card pair is
    // correct in both themes and is what scanner and themes already use.
    <div className="flex h-full min-h-0 bg-card text-card-foreground">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 px-4 pb-3 pt-4 md:px-6">
          <h1 className="text-2xl font-extrabold tracking-tight">News</h1>
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset',
              connected
                ? 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/40 dark:text-emerald-300'
                : 'bg-muted text-muted-foreground ring-border'
            )}
          >
            <span className="relative flex size-2">
              {connected && (
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              )}
              <span
                className={cn(
                  'relative inline-flex size-2 rounded-full',
                  connected ? 'bg-emerald-500' : 'bg-muted-foreground/50'
                )}
              />
            </span>
            {connected ? 'Live' : 'Connecting…'}
          </span>
          <span className="hidden text-xs text-muted-foreground sm:inline">
            <span className="mr-2 text-border">|</span>Times in ET
          </span>

          {canCurate && (
            // Staff only: the desk is a moderation tool.
            <button
              type="button"
              onClick={() => setDeskOpen(true)}
              title="News Desk: what gets posted into chat"
              className="ml-auto inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-[13px] font-semibold transition hover:bg-accent"
            >
              <Megaphone className="size-4" />
              <span className="hidden sm:inline">Desk</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setAlertsOpen(true)}
            title={
              activeWatchCount > 0
                ? `${activeWatchCount} alert rule${activeWatchCount === 1 ? '' : 's'} active`
                : 'Set up alerts'
            }
            className={cn(
              'inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-[13px] font-semibold transition hover:bg-accent',
              !canCurate && 'ml-auto'
            )}
          >
            <Bell className="size-4" />
            <span className="hidden sm:inline">Alerts</span>
            {unread > 0 && (
              // Alerts that fired and have not been looked at -- including
              // the ones that fired with no tab open at all.
              <span className="rounded-md bg-red-600 px-1.5 text-[11px] font-bold text-white tabular-nums">
                {unread}
              </span>
            )}
          </button>
        </header>

        <NewsToolbar
          filters={filters}
          sources={sources}
          alertThreshold={alertThreshold}
          searchRef={searchRef}
          onCap={onCap}
          onQuery={onQuery}
          onToggle={onToggle}
          onSetMany={onSetMany}
          onMinScore={onMinScore}
          onAnyTicker={onAnyTicker}
          onReset={onReset}
        />

        <div className="relative min-h-0 flex-1">
          {/* When the first day header has scrolled away, the pill floats. */}
          {newStoriesPill && (
            <div className="pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center [&>*]:pointer-events-auto">
              {newStoriesPill}
            </div>
          )}

          <div ref={scrollRef} onScroll={onScroll} className="scrollbar-slim h-full overflow-y-auto">
            {items.length === 0 ? (
              <EmptyState
                cap={filters.cap}
                filtered={activeFilterCount(filters) > 0}
                onReset={onReset}
                onAll={() => onCap('all')}
              />
            ) : (
              <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
                {virtualItems.map((virtualRow) => {
                  const row = rows[virtualRow.index];
                  return (
                    <div
                      key={virtualRow.key}
                      ref={virtualizer.measureElement}
                      data-index={virtualRow.index}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        transform: `translateY(${virtualRow.start}px)`,
                      }}
                    >
                      {row.kind === 'day' ? (
                        <div className="flex items-center gap-3 px-4 pb-2 pt-4 md:px-6">
                          <span className="text-[13px] font-extrabold uppercase tracking-wide">
                            {row.label}
                          </span>
                                                  </div>
                      ) : (
                        <NewsRow
                          item={row.item}
                          alertThreshold={alertThreshold}
                          canCurate={canCurate}
                          fresh={fresh.has(row.item.id)}
                          focused={cursorIndex === row.index}
                          selected={selected?.item.id === row.item.id}
                          selectedTicker={selected?.item.id === row.item.id ? selected.ticker : null}
                          onOpen={(ticker) => {
                            setCursorIndex(row.index);
                            openTicker(row.item, ticker);
                          }}
                          onCurate={(mode) => setCurating({ mode, item: row.item })}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {loadMore.state !== 'idle' && (
              <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" /> Loading older stories…
              </div>
            )}
          </div>
        </div>
      </div>

      {wide && panel && (
        <aside className="w-[440px] shrink-0 border-l border-border/70">{panel}</aside>
      )}

      {!wide && (
        <Sheet open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
          <SheetContent
            side={tablet ? 'right' : 'bottom'}
            className={cn(
              'gap-0 p-0 [&>button:last-child]:hidden',
              tablet ? 'w-full sm:max-w-md' : 'h-[88vh] rounded-t-2xl'
            )}
          >
            <SheetTitle className="sr-only">{selected?.ticker ?? 'Ticker'}</SheetTitle>
            {!tablet && (
              <div className="flex justify-center pb-1 pt-2" aria-hidden>
                <span className="h-1 w-10 rounded-full bg-muted-foreground/40" />
              </div>
            )}
            <div className="min-h-0 flex-1">{panel}</div>
          </SheetContent>
        </Sheet>
      )}

      <NewsAlertsDialog
        open={alertsOpen}
        onOpenChange={setAlertsOpen}
        rules={watches}
        alertThreshold={alertThreshold}
        alerts={alerts}
        unread={unread}
        onAllRead={() => {
          setUnread(0);
          setAlerts((current) =>
            current.map((alert) => (alert.readAt ? alert : { ...alert, readAt: new Date().toISOString() }))
          );
        }}
      />

      {canCurate && <NewsDeskDialog open={deskOpen} onOpenChange={setDeskOpen} />}

      <NewsCurateDialog
        mode={curating?.mode ?? null}
        item={curating?.item ?? null}
        themes={themes}
        onClose={() => setCurating(null)}
      />
    </div>
  );
}

function EmptyState({
  cap,
  filtered,
  onReset,
  onAll,
}: {
  cap: CapSegment;
  filtered: boolean;
  onReset: () => void;
  onAll: () => void;
}) {
  return (
    <div className="flex flex-col items-center px-6 pb-20 pt-6 text-center">
      {filtered && (
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/60 px-3 py-1 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-500/10 dark:text-emerald-300"
        >
          <Filter className="size-3" /> Filters applied <XCircle className="size-3.5" />
        </button>
      )}
      <EmptyIllustration />
      <p className="text-2xl font-extrabold tracking-tight">No stories match this view</p>
      <p className="mt-2 max-w-md text-[15px] leading-relaxed text-muted-foreground">
        {filtered
          ? 'Your current filters are hiding all news stories. Try resetting your filters or show all market caps.'
          : 'New stories arrive here live. Nothing has come in for this view yet.'}
      </p>
      <div className="mt-6 flex gap-3">
        {filtered && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex h-11 items-center gap-2 rounded-lg border border-border px-5 text-sm font-semibold transition hover:bg-accent"
          >
            <RotateCcw className="size-4" /> Reset filters
          </button>
        )}
        {cap !== 'all' && (
          <button
            type="button"
            onClick={onAll}
            className="inline-flex h-11 items-center rounded-lg bg-emerald-400 px-5 text-sm font-bold text-emerald-950 transition hover:bg-emerald-300"
          >
            Show all caps
          </button>
        )}
      </div>
    </div>
  );
}

/** A folded newspaper on a soft glow, with a few sparks: friendly, not cute. */
function EmptyIllustration() {
  return (
    <div className="relative my-8 flex size-44 items-center justify-center" aria-hidden>
      <div className="absolute inset-4 rounded-full bg-sky-500/10 blur-2xl" />
      <div className="absolute inset-6 rounded-[40%] bg-muted/80" />
      <div className="relative flex h-24 w-20 rotate-[-8deg] flex-col gap-1.5 rounded-xl border border-border bg-card p-3 shadow-xl">
        <div className="flex justify-center gap-2.5 pb-1">
          <span className="size-1.5 rounded-full bg-card-foreground/80" />
          <span className="size-1.5 rounded-full bg-card-foreground/80" />
        </div>
        <span className="mx-auto h-1 w-4 rounded-full bg-card-foreground/60" />
        <span className="mt-1 h-1.5 w-full rounded bg-sky-500/40" />
        <span className="h-1.5 w-4/5 rounded bg-muted-foreground/30" />
        <span className="h-1.5 w-full rounded bg-muted-foreground/30" />
        <span className="h-1.5 w-3/5 rounded bg-muted-foreground/30" />
      </div>
      <Sparkles className="absolute left-3 top-14 size-5 text-sky-500/70" />
      <Sparkles className="absolute bottom-10 right-3 size-4 text-sky-500/60" />
      <span className="absolute right-12 top-4 h-4 w-1 rotate-[20deg] rounded-full bg-emerald-400" />
      <span className="absolute right-6 top-8 h-1 w-4 -rotate-[20deg] rounded-full bg-emerald-400" />
      <span className="absolute right-16 top-2 h-3 w-1 -rotate-[10deg] rounded-full bg-emerald-400/70" />
    </div>
  );
}

/**
 * One story, as a row of columns:
 *
 *   07:15 │ CGIX $112M │ Cancer Genetics announces $25.0M…  │ ▮▮▮▮▮ 92 │ Offering │ PR Newswire │ 424B5
 *
 * Time, ticker and headline are what the eye scans down; score, catalyst,
 * source and form sit in aligned columns to the right so a column can be read
 * on its own ("which of these are offerings?"). Columns drop out by the width
 * of the FEED, not the window (container queries), so the layout holds up
 * both on a phone and beside the open ticker panel.
 *
 * Clicking the row or a ticker opens the ticker panel; the headline is a real
 * link to the story, so middle-click and copy-link still work.
 */
function NewsRow({
  item,
  alertThreshold,
  canCurate,
  fresh,
  focused,
  selected,
  selectedTicker,
  onOpen,
  onCurate,
}: {
  item: NewsFeedItem;
  alertThreshold: number;
  canCurate: boolean;
  fresh: boolean;
  focused: boolean;
  selected: boolean;
  selectedTicker: string | null;
  onOpen: (ticker?: string) => void;
  onCurate: (mode: CurateMode) => void;
}) {
  const hot = item.score >= alertThreshold;
  const curatable = canCurate && item.tickers.length > 0;
  const openable = item.tickers.length > 0;

  return (
    <div className="@container px-2 md:px-4">
      <div
        onClick={() => openable && onOpen()}
        className={cn(
          'group relative flex items-center gap-3 rounded-lg border border-transparent py-2.5 pl-3 pr-2 transition-colors',
          'border-b-border/50',
          openable && 'cursor-pointer',
          selected ? 'border-sky-500/40 bg-sky-500/[0.08]' : 'hover:bg-accent/40',
          focused && !selected && 'bg-accent/30',
          fresh && 'animate-in fade-in slide-in-from-top-1 bg-emerald-500/[0.08] duration-500'
        )}
      >
        {/* Hot stories carry an edge, so they are findable while scrolling fast. */}
        <span
          aria-hidden
          className={cn(
            'absolute inset-y-1.5 left-0 w-[3px] rounded-full',
            hot ? 'bg-amber-500' : 'bg-transparent'
          )}
        />

        <span className="w-11 shrink-0 font-mono text-[13px] font-bold tabular-nums">
          {timeFormatter.format(new Date(item.publishedAt))}
        </span>

        <span className="flex w-[6.25rem] shrink-0 flex-col items-start gap-1 @xl:w-[7.25rem] @2xl:w-[8.5rem]">
          {item.tickers.length > 0 ? (
            <>
              {item.tickers.slice(0, 2).map((ticker) => (
                <TickerChip
                  key={ticker}
                  ticker={ticker}
                  marketCap={item.marketCaps?.[ticker]}
                  selected={selectedTicker === ticker}
                  onSelect={(symbol) => onOpen(symbol)}
                />
              ))}
              {item.tickers.length > 2 && (
                <span className="text-[11px] text-muted-foreground">+{item.tickers.length - 2} more</span>
              )}
            </>
          ) : (
            <span className="text-xs text-muted-foreground">—</span>
          )}
        </span>

        <a
          href={item.url}
          target="_blank"
          // noreferrer alongside noopener: these are third-party wire links.
          rel="noopener noreferrer"
          onClick={(event) => event.stopPropagation()}
          className={cn(
            'line-clamp-3 min-w-0 flex-1 text-[14px] leading-snug text-card-foreground no-underline decoration-muted-foreground/40 underline-offset-2 hover:underline @xl:line-clamp-2',
            hot ? 'font-bold' : 'font-semibold'
          )}
        >
          {item.haltReason && (
            <span className="mr-1.5 rounded bg-red-600/15 px-1 font-mono text-[11px] font-bold text-red-700 dark:text-red-300">
              {item.haltReason}
            </span>
          )}
          {item.headline}
        </a>

        <span className="shrink-0">
          <ScorePill score={item.score} threshold={alertThreshold} />
        </span>
        <span className="hidden w-[5.5rem] shrink-0 justify-center @xl:flex">
          <CatalystBadge catalyst={item.catalyst} className="w-full" />
        </span>
        <span className="hidden w-28 shrink-0 @3xl:flex">
          <SourceBadge feedName={item.feedName} tier={item.tier} />
        </span>
        <span className="hidden w-14 shrink-0 truncate font-mono text-[12px] text-muted-foreground @4xl:block">
          {item.formType ?? ''}
        </span>

        {/* Hover actions float over the right edge instead of taking a column. */}
        <span className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-0.5 rounded-lg border border-border bg-card/95 p-0.5 opacity-0 shadow-sm backdrop-blur transition focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:hidden">
          {curatable && (
            <>
              <RowAction label={`Send ${item.tickers[0]} to Scanner`} onClick={() => onCurate('scanner')}>
                <Radar className="size-3.5" />
              </RowAction>
              <RowAction label={`Add ${item.tickers[0]} to a Theme`} onClick={() => onCurate('theme')}>
                <Layers className="size-3.5" />
              </RowAction>
            </>
          )}
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(event) => event.stopPropagation()}
            title="Open story"
            aria-label="Open story"
            className="rounded-md p-1.5 text-muted-foreground transition hover:bg-accent hover:text-card-foreground"
          >
            <ArrowUpRight className="size-3.5" />
          </a>
        </span>
      </div>
    </div>
  );
}

function RowAction({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className="rounded-md p-1.5 text-muted-foreground transition hover:bg-accent hover:text-card-foreground"
    >
      {children}
    </button>
  );
}
