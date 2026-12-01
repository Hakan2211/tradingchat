import * as React from 'react';
import { ArrowDown, ArrowUp, ImageIcon, Search } from 'lucide-react';
import { cn } from '#/lib/utils';
import { TickerChip } from '#/components/news/news-badges';
import { money, pct, tradePnl, tradePnlPct, type JournalTrade } from '#/utils/journal/stats';

/**
 * The trades table. Sortable by date and P&L, searchable by ticker, setup or
 * mistake. A row selects the trade into the side panel; the row stays
 * highlighted so the trader can walk the list with ↑/↓ (handled by the page).
 */

type SortKey = 'date' | 'pnl';

const dateFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

export function sortTrades(trades: JournalTrade[], key: SortKey, desc: boolean): JournalTrade[] {
  const sorted = [...trades].sort((a, b) =>
    key === 'date'
      ? a.tradeDate.localeCompare(b.tradeDate)
      : (tradePnl(a) ?? 0) - (tradePnl(b) ?? 0)
  );
  return desc ? sorted.reverse() : sorted;
}

export function filterTrades(trades: JournalTrade[], query: string): JournalTrade[] {
  const q = query.trim().toLowerCase();
  if (!q) return trades;
  return trades.filter(
    (t) =>
      t.ticker.toLowerCase().includes(q) ||
      t.setups.some((s) => s.toLowerCase().includes(q)) ||
      t.mistakes.some((s) => s.toLowerCase().includes(q))
  );
}

export function TradesTable({
  trades,
  total,
  query,
  onQuery,
  sort,
  onSort,
  selectedId,
  onSelect,
}: {
  trades: JournalTrade[];
  total: number;
  query: string;
  onQuery: (q: string) => void;
  sort: { key: SortKey; desc: boolean };
  onSort: (key: SortKey) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-border/70 bg-card">
      <div className="flex flex-wrap items-center gap-3 border-b border-border/70 px-4 py-3">
        <h2 className="text-[15px] font-bold">
          Trades <span className="font-mono text-muted-foreground">({total})</span>
        </h2>
        <label className="relative ml-auto flex w-full items-center sm:w-72">
          <Search className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder="Search trades (ticker, setup, tag…)"
            className="h-9 w-full rounded-lg border border-border bg-muted/40 pl-9 pr-3 text-[13px] placeholder:text-muted-foreground focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
          />
        </label>
      </div>

      {trades.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          {total === 0 ? 'No trades in this range yet.' : 'No trades match that search.'}
        </p>
      ) : (
        <div className="scrollbar-slim overflow-x-auto">
          <table className="w-full min-w-[860px] text-[13px]">
            <thead>
              <tr className="border-b border-border/70 text-left text-xs text-muted-foreground">
                <Th>
                  <SortButton active={sort.key === 'date'} desc={sort.desc} onClick={() => onSort('date')}>
                    Date
                  </SortButton>
                </Th>
                <Th>Ticker</Th>
                <Th>Side</Th>
                <Th>Entry → Exit</Th>
                <Th className="text-right">Size</Th>
                <Th className="text-right">
                  <SortButton active={sort.key === 'pnl'} desc={sort.desc} onClick={() => onSort('pnl')}>
                    P&L $
                  </SortButton>
                </Th>
                <Th className="text-right">P&L %</Th>
                <Th>Outcome</Th>
                <Th>Setup</Th>
                <Th>Mistakes</Th>
                <Th className="text-center">Chart</Th>
              </tr>
            </thead>
            <tbody>
              {trades.map((t) => {
                const pnl = tradePnl(t);
                const pnlPct = tradePnlPct(t);
                const selected = t.id === selectedId;
                return (
                  <tr
                    key={t.id}
                    onClick={() => onSelect(t.id)}
                    className={cn(
                      'cursor-pointer border-b border-border/40 transition-colors last:border-0',
                      selected ? 'bg-sky-500/[0.09]' : 'hover:bg-accent/40'
                    )}
                  >
                    <Td className="whitespace-nowrap font-mono text-xs">{dateFormat.format(new Date(t.tradeDate))}</Td>
                    <Td>
                      <TickerChip ticker={t.ticker} marketCap={t.marketCap} />
                    </Td>
                    <Td>
                      <SidePill direction={t.direction} />
                    </Td>
                    <Td className="whitespace-nowrap font-mono">
                      {t.entryPrice != null && t.exitPrice != null ? (
                        <>
                          ${t.entryPrice} <span className="text-muted-foreground">→</span> ${t.exitPrice}
                        </>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </Td>
                    <Td className="text-right font-mono">
                      {t.positionSize != null ? t.positionSize.toLocaleString('en-US') : '—'}
                    </Td>
                    <Td className={cn('text-right font-mono font-bold', tone(pnl))}>{money(pnl, { sign: true })}</Td>
                    <Td className={cn('text-right font-mono', tone(pnlPct))}>{pct(pnlPct)}</Td>
                    <Td>
                      <OutcomePill outcome={t.outcome} />
                    </Td>
                    <Td>
                      {t.setups[0] ? (
                        <span className="whitespace-nowrap rounded-md bg-sky-500/15 px-2 py-0.5 text-xs font-medium text-sky-800 ring-1 ring-inset ring-sky-500/30 dark:text-sky-200">
                          {t.setups[0]}
                          {t.setups.length > 1 && ` +${t.setups.length - 1}`}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </Td>
                    <Td>
                      {t.mistakes.length ? (
                        <span className="whitespace-nowrap rounded-md bg-red-500/15 px-2 py-0.5 text-xs font-medium text-red-700 ring-1 ring-inset ring-red-500/40 dark:text-red-300">
                          {t.mistakes[0]}
                          {t.mistakes.length > 1 && ` +${t.mistakes.length - 1}`}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </Td>
                    <Td className="text-center">
                      {t.imageId ? (
                        <img
                          src={`/resources/journal-images/${t.imageId}`}
                          alt=""
                          loading="lazy"
                          className="mx-auto h-7 w-12 rounded border border-border/70 object-cover"
                        />
                      ) : (
                        <ImageIcon className="mx-auto size-4 text-muted-foreground/40" />
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function tone(value: number | null) {
  if (value == null) return 'text-muted-foreground';
  return value > 0 ? 'text-emerald-600 dark:text-emerald-400' : value < 0 ? 'text-red-600 dark:text-red-400' : '';
}

export function SidePill({ direction }: { direction: 'LONG' | 'SHORT' }) {
  return (
    <span
      className={cn(
        'rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset',
        direction === 'LONG'
          ? 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/40 dark:text-emerald-300'
          : 'bg-red-500/15 text-red-700 ring-red-500/40 dark:text-red-300'
      )}
    >
      {direction === 'LONG' ? 'Long' : 'Short'}
    </span>
  );
}

export function OutcomePill({ outcome }: { outcome: 'WIN' | 'LOSS' | 'BREAKEVEN' }) {
  const styles = {
    WIN: 'bg-emerald-500 text-emerald-950',
    LOSS: 'bg-red-600 text-white',
    BREAKEVEN: 'bg-slate-500 text-white',
  } as const;
  return (
    <span className={cn('rounded-md px-2 py-0.5 text-xs font-bold', styles[outcome])}>
      {outcome === 'WIN' ? 'Win' : outcome === 'LOSS' ? 'Loss' : 'BE'}
    </span>
  );
}

function Th({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <th className={cn('px-3 py-2.5 font-medium first:pl-4 last:pr-4', className)}>{children}</th>;
}
function Td({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <td className={cn('px-3 py-2.5 first:pl-4 last:pr-4', className)}>{children}</td>;
}

function SortButton({
  active,
  desc,
  onClick,
  children,
}: {
  active: boolean;
  desc: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn('inline-flex items-center gap-1 hover:text-card-foreground', active && 'text-card-foreground')}
    >
      {children}
      {active && (desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />)}
    </button>
  );
}
