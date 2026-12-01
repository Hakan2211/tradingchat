// app/routes/app/journal/journal-index.tsx
import * as React from 'react';
import { type LoaderFunctionArgs, useLoaderData, useRevalidator, useSearchParams } from 'react-router';
import { CalendarDays, Plus, X } from 'lucide-react';
import { prisma } from '#/utils/db.server';
import { requireUserId } from '#/utils/auth.server';
import { cn } from '#/lib/utils';
import { Sheet, SheetContent, SheetTitle } from '#/components/ui/sheet';
import {
  computeStats,
  etDayKey,
  inRange,
  parseRange,
  rangeBounds,
  type JournalRange,
  type JournalTrade,
} from '#/utils/journal/stats';
import type { JournalTradeDetail } from '#/utils/journal/types';
import { EquityCurveCard, InsightsRow, KpiRow, PnlCalendarCard } from '#/components/journal/journal-dashboard';
import { filterTrades, sortTrades, TradesTable } from '#/components/journal/journal-trades-table';
import { TradeDetailPanel, TradeFormPanel } from '#/components/journal/journal-trade-panel';

/**
 * The trading journal: one trader's performance at a glance, every trade a
 * click away.
 *
 * All of the trader's trades load at once (a personal journal is hundreds of
 * rows, not millions) and every number -- KPIs, equity curve, calendar,
 * insights -- is computed in the browser from them, so changing the range is
 * instant. URL state: `range`, `trade` (open in the side panel), `new`.
 */
export async function loader({ request }: LoaderFunctionArgs) {
  const userId = await requireUserId(request);
  const rows = await prisma.tradeEntry.findMany({
    where: { userId },
    orderBy: { tradeDate: 'desc' },
    select: {
      id: true,
      ticker: true,
      direction: true,
      outcome: true,
      tradeDate: true,
      entryPrice: true,
      exitPrice: true,
      positionSize: true,
      pnl: true,
      emotionalState: true,
      tags: { select: { tagName: true, tagType: true } },
      images: { select: { id: true }, orderBy: { imageOrder: 'asc' }, take: 1 },
    },
  });
  const caps = await prisma.symbolUniverse.findMany({
    where: { ticker: { in: [...new Set(rows.map((r) => r.ticker))] } },
    select: { ticker: true, marketCap: true },
  });
  const capOf = new Map(caps.map((c) => [c.ticker, c.marketCap]));

  const trades: JournalTrade[] = rows.map((r) => ({
    id: r.id,
    ticker: r.ticker,
    direction: r.direction,
    outcome: r.outcome,
    tradeDate: r.tradeDate.toISOString(),
    entryPrice: r.entryPrice,
    exitPrice: r.exitPrice,
    positionSize: r.positionSize,
    pnl: r.pnl,
    emotionalState: r.emotionalState,
    setups: r.tags.filter((t) => t.tagType === 'SETUP').map((t) => t.tagName),
    mistakes: r.tags.filter((t) => t.tagType === 'MISTAKE').map((t) => t.tagName),
    otherTags: r.tags.filter((t) => t.tagType !== 'SETUP' && t.tagType !== 'MISTAKE').map((t) => t.tagName),
    imageId: r.images[0]?.id ?? null,
    marketCap: capOf.get(r.ticker) ?? null,
  }));
  return { trades };
}

const RANGE_LABELS: Record<JournalRange, string> = {
  week: 'This week',
  month: 'Month',
  ytd: 'YTD',
  all: 'All',
};

const rangeDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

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

export default function JournalIndexPage() {
  const { trades } = useLoaderData<typeof loader>();
  const [searchParams, setSearchParams] = useSearchParams();
  const revalidator = useRevalidator();
  const wide = useMinWidth(1280);

  const range = parseRange(searchParams.get('range'));
  const selectedId = searchParams.get('trade');
  const creating = searchParams.get('new') === '1';
  const [editing, setEditing] = React.useState<JournalTradeDetail | null>(null);
  const [query, setQuery] = React.useState('');
  const [day, setDay] = React.useState<string | null>(null);
  const [sort, setSort] = React.useState<{ key: 'date' | 'pnl'; desc: boolean }>({ key: 'date', desc: true });

  const setParams = React.useCallback(
    (mutate: (p: URLSearchParams) => void) => {
      const params = new URLSearchParams(searchParams);
      mutate(params);
      setSearchParams(params, { preventScrollReset: true, replace: true });
    },
    [searchParams, setSearchParams]
  );

  const inRangeTrades = React.useMemo(() => trades.filter((t) => inRange(t, range)), [trades, range]);
  const stats = React.useMemo(() => computeStats(inRangeTrades), [inRangeTrades]);
  const tableTrades = React.useMemo(() => {
    const base = day ? trades.filter((t) => etDayKey(t.tradeDate) === day) : inRangeTrades;
    return sortTrades(filterTrades(base, query), sort.key, sort.desc);
  }, [trades, inRangeTrades, day, query, sort]);

  const knownSetups = React.useMemo(() => [...new Set(trades.flatMap((t) => t.setups))], [trades]);
  const knownMistakes = React.useMemo(() => [...new Set(trades.flatMap((t) => t.mistakes))], [trades]);

  const selectedIndex = selectedId ? tableTrades.findIndex((t) => t.id === selectedId) : -1;
  const select = React.useCallback(
    (id: string | null) =>
      setParams((p) => {
        p.delete('new');
        if (id) p.set('trade', id);
        else p.delete('trade');
      }),
    [setParams]
  );
  const step = (delta: number) => {
    const next = tableTrades[selectedIndex + delta];
    if (next) select(next.id);
  };

  const closePanel = () => {
    setEditing(null);
    setParams((p) => {
      p.delete('trade');
      p.delete('new');
    });
  };

  // ↑/↓ walk the list while a trade is open; Esc closes the panel.
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (event.key === 'Escape' && (selectedId || creating || editing)) closePanel();
      if (!selectedId || editing) return;
      if (event.key === 'ArrowDown' || event.key === 'j') {
        event.preventDefault();
        step(1);
      } else if (event.key === 'ArrowUp' || event.key === 'k') {
        event.preventDefault();
        step(-1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const onSaved = React.useCallback(
    (id: string) => {
      setEditing(null);
      revalidator.revalidate();
      select(id);
    },
    [revalidator, select]
  );
  const onDeleted = React.useCallback(() => {
    revalidator.revalidate();
    select(null);
  }, [revalidator, select]);

  const { from } = rangeBounds(range);
  const rangeText =
    range === 'all'
      ? trades.length
        ? `${rangeDate.format(new Date(`${etDayKey(trades[trades.length - 1].tradeDate)}T00:00:00Z`))} – today`
        : 'All time'
      : `${rangeDate.format(new Date(`${from}T00:00:00Z`))} – today`;

  const panel = editing || creating ? (
    <TradeFormPanel
      key={editing?.id ?? 'new'}
      initial={editing}
      knownSetups={knownSetups}
      knownMistakes={knownMistakes}
      onClose={() => (editing ? setEditing(null) : closePanel())}
      onSaved={onSaved}
    />
  ) : selectedId ? (
    <TradeDetailPanel
      tradeId={selectedId}
      position={selectedIndex + 1}
      total={tableTrades.length}
      onPrev={() => step(-1)}
      onNext={() => step(1)}
      onEdit={setEditing}
      onClose={closePanel}
      onDeleted={onDeleted}
    />
  ) : null;

  return (
    <div className="flex h-full min-h-0 bg-card text-card-foreground">
      <div className="scrollbar-slim min-w-0 flex-1 overflow-y-auto">
        <div className="@container space-y-4 px-4 pb-10 pt-5 md:px-6">
          <header className="flex flex-wrap items-center gap-3">
            <div className="mr-auto">
              <h1 className="text-2xl font-extrabold tracking-tight">Trading Journal</h1>
              <p className="text-[13px] text-muted-foreground">Track trades, analyze performance, and find your edge.</p>
            </div>
            <div role="radiogroup" aria-label="Range" className="inline-flex h-9 items-center rounded-lg bg-muted p-1">
              {(Object.keys(RANGE_LABELS) as JournalRange[]).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={range === value}
                  onClick={() => {
                    setDay(null);
                    setParams((p) => p.set('range', value));
                  }}
                  className={cn(
                    'h-7 rounded-md px-3 text-[13px] font-semibold transition',
                    range === value ? 'bg-emerald-400 text-emerald-950 shadow-sm' : 'text-muted-foreground hover:text-card-foreground'
                  )}
                >
                  {RANGE_LABELS[value]}
                </button>
              ))}
            </div>
            <span className="hidden items-center gap-2 rounded-lg border border-border px-3 py-2 text-[13px] text-muted-foreground lg:inline-flex">
              <CalendarDays className="size-4" /> {rangeText}
            </span>
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setParams((p) => {
                  p.delete('trade');
                  p.set('new', '1');
                });
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-400 px-4 text-[13px] font-bold text-emerald-950 transition hover:bg-emerald-300"
            >
              <Plus className="size-4" /> New trade
            </button>
          </header>

          <KpiRow stats={stats} />

          <div className="grid gap-4 @5xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <EquityCurveCard trades={inRangeTrades} netPnl={stats.netPnl} />
            <PnlCalendarCard trades={trades} onPickDay={(key) => setDay(key === day ? null : key)} />
          </div>

          {day && (
            <button
              type="button"
              onClick={() => setDay(null)}
              className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/50 bg-sky-500/10 px-3 py-1 text-xs font-semibold text-sky-700 dark:text-sky-300"
            >
              Showing {rangeDate.format(new Date(`${day}T00:00:00Z`))} <X className="size-3.5" />
            </button>
          )}

          <TradesTable
            trades={tableTrades}
            total={day ? tableTrades.length : inRangeTrades.length}
            query={query}
            onQuery={setQuery}
            sort={sort}
            onSort={(key) => setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: true }))}
            selectedId={selectedId}
            onSelect={(id) => {
              setEditing(null);
              select(id);
            }}
          />

          <div>
            <h2 className="mb-3 text-lg font-extrabold">Insights</h2>
            <InsightsRow trades={inRangeTrades} />
          </div>
        </div>
      </div>

      {wide && panel && <aside className="w-[460px] shrink-0 border-l border-border/70">{panel}</aside>}
      {!wide && (
        <Sheet open={Boolean(panel)} onOpenChange={(open) => !open && closePanel()}>
          <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-lg [&>button:last-child]:hidden">
            <SheetTitle className="sr-only">Trade</SheetTitle>
            {panel}
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}
