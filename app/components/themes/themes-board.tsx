import * as React from 'react';
import { Link, useFetcher } from 'react-router';
import {
  Atom,
  Bitcoin,
  Cpu,
  Crown,
  Droplet,
  FlaskConical,
  Gem,
  Layers,
  Leaf,
  Newspaper,
  Pencil,
  Plus,
  Rocket,
  Shield,
  Trash2,
  Zap,
} from 'lucide-react';
import { cn } from '#/lib/utils';
import { useLiveQuotes } from '#/hooks/use-live-quotes';
import { formatPrice, formatVolume, type Quote } from '#/utils/quote-types';
import { formatMarketCap } from '#/utils/news/constants';
import { CatalystBadge, TickerChip } from '#/components/news/news-badges';
import { TRADING_TIME_ZONE } from '#/utils/trading-time';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '#/components/ui/alert-dialog';
import { ThemeForm, type ThemeFormData } from './theme-form';
import { ThemeTickerForm, type ThemeTickerFormData } from './theme-ticker-form';

type Headline = { headline: string; url: string; catalyst: string; publishedAt: string };
type Company = { name: string; marketCap: number | null };

type ThemeTicker = {
  id: string;
  ticker: string;
  role: 'LEADER' | 'SYMPATHY';
  float: string | null;
  volume: string | null;
  marketCap: string | null;
  priceAtAdd: string | null;
  notes: string | null;
  sortOrder: number;
  createdAt: string | Date;
};

type Theme = {
  id: string;
  name: string;
  description: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  sortOrder: number;
  _count: { tickers: number };
  tickers: ThemeTicker[];
};

/** A loose keyword -> icon match, so a theme gets a face without a schema change. */
function themeIcon(name: string) {
  const n = name.toLowerCase();
  if (/oil|gas|energy|crude/.test(n)) return Droplet;
  if (/weed|cannabis|hemp/.test(n)) return Leaf;
  if (/gold|silver|mining|metal|uranium/.test(n)) return Gem;
  if (/\bev\b|electric|battery|lithium/.test(n)) return Zap;
  if (/\bai\b|chip|semi|data/.test(n)) return Cpu;
  if (/quantum/.test(n)) return Atom;
  if (/crypto|bitcoin|btc|blockchain/.test(n)) return Bitcoin;
  if (/bio|pharma|fda|drug/.test(n)) return FlaskConical;
  if (/defen[cs]e|drone|military/.test(n)) return Shield;
  if (/space|rocket/.test(n)) return Rocket;
  return Layers;
}

function parseLoose(value: string | null): number | null {
  if (!value) return null;
  const n = Number(value.replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function pctText(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;
}

function tone(value: number | null | undefined) {
  if (value == null) return 'text-muted-foreground';
  return value > 0 ? 'text-emerald-600 dark:text-emerald-400' : value < 0 ? 'text-red-600 dark:text-red-400' : '';
}

type Row = ThemeTicker & {
  quote: Quote | undefined;
  company: Company | undefined;
  headline: Headline | undefined;
  sinceAdded: number | null;
  laggard: boolean;
};

function buildRows(
  theme: Theme,
  quotes: Record<string, Quote>,
  companies: Record<string, Company>,
  headlines: Record<string, Headline>
): Row[] {
  const rows = theme.tickers.map((t) => {
    const ticker = t.ticker.toUpperCase();
    const quote = quotes[ticker];
    const added = parseLoose(t.priceAtAdd);
    return {
      ...t,
      ticker,
      quote,
      company: companies[ticker],
      headline: headlines[ticker],
      sinceAdded: quote?.price != null && added ? ((quote.price - added) / added) * 100 : null,
      laggard: false,
    };
  });
  // A sympathy name that has not moved while its leader has is the
  // catch-up candidate -- the whole point of tracking sympathy plays.
  const leaderMove = Math.max(
    0,
    ...rows.filter((r) => r.role === 'LEADER').map((r) => r.quote?.changePct ?? 0)
  );
  for (const row of rows) {
    const move = row.quote?.changePct;
    row.laggard = row.role === 'SYMPATHY' && leaderMove >= 10 && move != null && move < Math.min(3, leaderMove / 4);
  }
  return rows.sort((a, b) => (b.quote?.changePct ?? -Infinity) - (a.quote?.changePct ?? -Infinity));
}

function themeMove(rows: Row[]): number | null {
  const moves = rows.map((r) => r.quote?.changePct).filter((v): v is number => v != null);
  return moves.length ? moves.reduce((a, b) => a + b, 0) / moves.length : null;
}

export function ThemesBoard({
  themes,
  canEdit,
  quotes: initialQuotes,
  headlines,
  companies,
}: {
  themes: Theme[];
  canEdit: boolean;
  quotes: Record<string, Quote>;
  headlines: Record<string, Headline>;
  companies: Record<string, Company>;
}) {
  const [tab, setTab] = React.useState<'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const visible = themes.filter((t) => t.status === tab);
  const [selectedId, setSelectedId] = React.useState<string | null>(
    () => themes.find((t) => t.status === 'ACTIVE')?.id ?? themes[0]?.id ?? null
  );
  const selected = themes.find((t) => t.id === selectedId) ?? visible[0] ?? null;

  const activeTickers = React.useMemo(
    () => themes.filter((t) => t.status === 'ACTIVE').flatMap((t) => t.tickers.map((x) => x.ticker.toUpperCase())),
    [themes]
  );
  const quotes = useLiveQuotes(
    selected ? [...activeTickers, ...selected.tickers.map((t) => t.ticker.toUpperCase())] : activeTickers,
    initialQuotes
  );

  const rowsByTheme = React.useMemo(
    () => new Map(themes.map((t) => [t.id, buildRows(t, quotes, companies, headlines)])),
    [themes, quotes, companies, headlines]
  );

  const [themeForm, setThemeForm] = React.useState<{ open: boolean; data: ThemeFormData | null }>({ open: false, data: null });
  const [tickerForm, setTickerForm] = React.useState<{ open: boolean; data: ThemeTickerFormData | null }>({ open: false, data: null });
  const [confirm, setConfirm] = React.useState<{ kind: 'theme' | 'ticker'; id: string; label: string } | null>(null);
  const remover = useFetcher();

  const rows = selected ? rowsByTheme.get(selected.id) ?? [] : [];
  const leader = rows.find((r) => r.role === 'LEADER') ?? rows[0];
  const Icon = selected ? themeIcon(selected.name) : Layers;
  const status = Object.values(quotes)[0]?.marketStatus;

  return (
    <div className="scrollbar-slim h-full min-h-0 overflow-y-auto bg-card text-card-foreground">
      <div className="@container space-y-5 px-4 pb-10 pt-5 md:px-6">
        <header className="flex flex-wrap items-start gap-3">
          <div className="mr-auto">
            <h1 className="text-2xl font-extrabold tracking-tight">Themes &amp; Sympathy Plays</h1>
            <p className="text-[13px] text-muted-foreground">
              Track high-momentum themes, their leaders, and the sympathy plays that follow.
            </p>
          </div>
          <LiveClock status={status ?? null} />
        </header>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex h-9 items-center rounded-lg bg-muted p-1">
            {(['ACTIVE', 'INACTIVE'] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => {
                  setTab(value);
                  setSelectedId(themes.find((t) => t.status === value)?.id ?? null);
                }}
                className={cn(
                  'h-7 rounded-md px-3 text-[13px] font-semibold transition',
                  tab === value ? 'bg-emerald-400 text-emerald-950 shadow-sm' : 'text-muted-foreground hover:text-card-foreground'
                )}
              >
                {value === 'ACTIVE' ? 'Active' : 'Inactive'} ({themes.filter((t) => t.status === value).length})
              </button>
            ))}
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={() => setThemeForm({ open: true, data: null })}
              className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-[13px] font-semibold transition hover:bg-accent"
            >
              <Plus className="size-4" /> New theme
            </button>
          )}
        </div>

        {visible.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border py-16 text-center text-sm text-muted-foreground">
            No {tab === 'ACTIVE' ? 'active' : 'inactive'} themes.
          </div>
        ) : (
          <div className="scrollbar-slim -mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2">
            {visible.map((theme) => {
              const themeRows = rowsByTheme.get(theme.id) ?? [];
              const move = themeMove(themeRows);
              const top = themeRows.find((r) => r.role === 'LEADER') ?? themeRows[0];
              const CardIcon = themeIcon(theme.name);
              const active = theme.id === selected?.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => setSelectedId(theme.id)}
                  className={cn(
                    'w-48 shrink-0 snap-start rounded-xl border p-3 text-left transition',
                    active
                      ? 'border-emerald-500/70 bg-emerald-500/[0.07] ring-1 ring-emerald-500/40'
                      : 'border-border/70 hover:border-border hover:bg-accent/30'
                  )}
                >
                  <div className="flex items-center gap-2">
                    <CardIcon className="size-5 shrink-0 text-amber-500" />
                    <span className="min-w-0 flex-1 truncate text-[15px] font-bold">{theme.name}</span>
                    {move != null && (
                      <span
                        className={cn(
                          'rounded-md px-1.5 py-0.5 font-mono text-xs font-bold',
                          move >= 0 ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300' : 'bg-red-500/20 text-red-700 dark:text-red-300'
                        )}
                      >
                        {pctText(move)}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{theme._count.tickers} tickers</p>
                  <div className="mt-2 flex items-end justify-between gap-2">
                    <p className="min-w-0 truncate text-xs">
                      {top ? (
                        <>
                          Leader: <span className="font-mono font-bold text-sky-600 dark:text-sky-400">{top.ticker}</span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">No tickers yet</span>
                      )}
                    </p>
                    <HeatBars move={move} />
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {selected && (
          <>
            <section className="rounded-xl border border-border/70 p-4 md:p-5">
              <div className="flex flex-wrap items-start gap-3">
                <Icon className="mt-1 size-7 shrink-0 text-amber-500" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-2xl font-extrabold">{selected.name} Theme</h2>
                    <span
                      className={cn(
                        'rounded-md px-2 py-0.5 text-xs font-bold',
                        selected.status === 'ACTIVE' ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300' : 'bg-muted text-muted-foreground'
                      )}
                    >
                      {selected.status === 'ACTIVE' ? 'Active' : 'Inactive'}
                    </span>
                    {canEdit && (
                      <span className="flex gap-1">
                        <IconAction
                          label="Edit theme"
                          onClick={() =>
                            setThemeForm({
                              open: true,
                              data: {
                                id: selected.id,
                                name: selected.name,
                                description: selected.description,
                                status: selected.status,
                                sortOrder: selected.sortOrder,
                              },
                            })
                          }
                        >
                          <Pencil className="size-3.5" />
                        </IconAction>
                        <IconAction
                          label="Delete theme"
                          danger
                          onClick={() => setConfirm({ kind: 'theme', id: selected.id, label: selected.name })}
                        >
                          <Trash2 className="size-3.5" />
                        </IconAction>
                      </span>
                    )}
                  </div>
                  {selected.description && <p className="mt-1 text-[13px] text-muted-foreground">{selected.description}</p>}
                </div>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setTickerForm({ open: true, data: null })}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-400 px-4 text-[13px] font-bold text-emerald-950 transition hover:bg-emerald-300"
                  >
                    <Plus className="size-4" /> Add ticker
                  </button>
                )}
              </div>

              {leader ? <LeaderBlock row={leader} /> : (
                <p className="mt-4 text-[13px] text-muted-foreground">No tickers in this theme yet.</p>
              )}
            </section>

            {rows.length > 0 && (
              <section className="overflow-hidden rounded-xl border border-border/70">
                <h3 className="border-b border-border/70 px-4 py-3 text-[15px] font-bold">
                  Sympathy plays ({selected.name})
                </h3>
                <div className="scrollbar-slim overflow-x-auto">
                  <table className="w-full min-w-[900px] text-[13px]">
                    <thead>
                      <tr className="border-b border-border/70 text-left text-xs text-muted-foreground">
                        {['Ticker', 'Role', 'Price', '% Today ▾', '% Since added', 'Float', 'Volume', 'Latest news / catalyst', 'Notes', ''].map((h, i) => (
                          <th key={i} className={cn('px-3 py-2.5 font-medium first:pl-4', i >= 2 && i <= 6 && 'text-right')}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.id} className="group border-b border-border/40 last:border-0 hover:bg-accent/30">
                          <td className="px-3 py-2.5 pl-4">
                            <Link to={`/news?q=${row.ticker}&cap=all`} title={`${row.ticker} news`}>
                              <TickerChip ticker={row.ticker} marketCap={row.company?.marketCap ?? parseLoose(row.marketCap)} />
                            </Link>
                          </td>
                          <td className="px-3 py-2.5">
                            <RolePill role={row.role} />
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono">{formatPrice(row.quote?.price)}</td>
                          <td className={cn('px-3 py-2.5 text-right font-mono font-bold', tone(row.quote?.changePct))}>
                            {pctText(row.quote?.changePct)}
                          </td>
                          <td className={cn('px-3 py-2.5 text-right font-mono', tone(row.sinceAdded))}>{pctText(row.sinceAdded)}</td>
                          <td className="px-3 py-2.5 text-right font-mono">{row.float ?? '—'}</td>
                          <td className="px-3 py-2.5 text-right font-mono">{formatVolume(row.quote?.volume)}</td>
                          <td className="max-w-[16rem] px-3 py-2.5">
                            {row.headline ? (
                              <a href={row.headline.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2" title={row.headline.headline}>
                                <CatalystBadge catalyst={row.headline.catalyst} />
                                <span className="truncate text-muted-foreground hover:text-card-foreground">{row.headline.headline}</span>
                              </a>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="max-w-[16rem] px-3 py-2.5">
                            {row.laggard ? (
                              <span className="font-medium text-amber-600 dark:text-amber-400">
                                Hasn't moved yet{row.notes ? ` · ${row.notes}` : ' — watching for catch-up'}
                              </span>
                            ) : (
                              <span className="line-clamp-2 text-muted-foreground">{row.notes ?? ''}</span>
                            )}
                          </td>
                          <td className="w-16 px-3 py-2.5 pr-4">
                            {canEdit && (
                              <span className="flex justify-end gap-1 opacity-0 transition group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                                <IconAction
                                  label={`Edit ${row.ticker}`}
                                  onClick={() =>
                                    setTickerForm({
                                      open: true,
                                      data: {
                                        id: row.id,
                                        ticker: row.ticker,
                                        role: row.role,
                                        float: row.float,
                                        volume: row.volume,
                                        marketCap: row.marketCap,
                                        priceAtAdd: row.priceAtAdd,
                                        notes: row.notes,
                                        sortOrder: row.sortOrder,
                                      },
                                    })
                                  }
                                >
                                  <Pencil className="size-3.5" />
                                </IconAction>
                                <IconAction label={`Remove ${row.ticker}`} danger onClick={() => setConfirm({ kind: 'ticker', id: row.id, label: row.ticker })}>
                                  <Trash2 className="size-3.5" />
                                </IconAction>
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}
      </div>

      <ThemeForm open={themeForm.open} onOpenChange={(open) => setThemeForm((s) => ({ ...s, open }))} initialData={themeForm.data} />
      {selected && (
        <ThemeTickerForm
          open={tickerForm.open}
          onOpenChange={(open) => setTickerForm((s) => ({ ...s, open }))}
          themeId={selected.id}
          themeName={selected.name}
          initialData={tickerForm.data}
        />
      )}

      <AlertDialog open={Boolean(confirm)} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent className="border-border bg-card text-card-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.kind === 'theme' ? `Delete the ${confirm.label} theme?` : `Remove ${confirm?.label}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.kind === 'theme'
                ? 'The theme and all of its tickers will be deleted. This cannot be undone.'
                : 'The ticker will be removed from this theme. This cannot be undone.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-border bg-card text-card-foreground hover:bg-accent">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 text-white hover:bg-red-500"
              onClick={() => {
                if (!confirm) return;
                remover.submit(
                  { intent: confirm.kind === 'theme' ? 'deleteTheme' : 'removeTicker', id: confirm.id },
                  { method: 'post', action: '/resources/themes' }
                );
                setConfirm(null);
              }}
            >
              {confirm?.kind === 'theme' ? 'Delete' : 'Remove'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

const addedFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: TRADING_TIME_ZONE });

function LeaderBlock({ row }: { row: Row }) {
  const change = row.quote?.changePct;
  return (
    <div className="mt-4 grid gap-4 border-t border-border/60 pt-4 @3xl:grid-cols-[auto_auto_1fr_1.2fr] @3xl:items-center">
      <div>
        <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold uppercase text-amber-700 ring-1 ring-inset ring-amber-500/40 dark:text-amber-300">
          <Crown className="size-3" /> {row.role === 'LEADER' ? 'Leader' : 'Top mover'}
        </span>
        <Link to={`/news?q=${row.ticker}&cap=all`} className="mt-1 block font-mono text-4xl font-extrabold tracking-tight text-sky-600 hover:underline dark:text-sky-400">
          {row.ticker}
        </Link>
        <p className="max-w-[14rem] truncate text-xs text-muted-foreground">{row.company?.name ?? ''}</p>
      </div>
      <div>
        <div className="flex items-center gap-2">
          <span className="font-mono text-3xl font-bold">{formatPrice(row.quote?.price)}</span>
          {change != null && (
            <span className={cn('rounded-md px-2 py-0.5 font-mono text-sm font-bold', change >= 0 ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300' : 'bg-red-500/20 text-red-700 dark:text-red-300')}>
              {pctText(change)}
            </span>
          )}
        </div>
        {row.sinceAdded != null && (
          <span className={cn('mt-1.5 inline-block rounded-md border px-2 py-0.5 text-xs font-semibold', row.sinceAdded >= 0 ? 'border-emerald-500/50 text-emerald-700 dark:text-emerald-300' : 'border-red-500/50 text-red-700 dark:text-red-300')}>
            {pctText(row.sinceAdded)} since added {addedFormat.format(new Date(row.createdAt))}
          </span>
        )}
      </div>
      <dl className="grid grid-cols-3 gap-4 text-sm">
        <Stat label="Float" value={row.float ?? '—'} />
        <Stat label="Volume" value={formatVolume(row.quote?.volume)} />
        <Stat label="Market cap" value={formatMarketCap(row.company?.marketCap) ?? row.marketCap ?? '—'} accent />
      </dl>
      <div className="min-w-0 rounded-lg border border-border/60 p-3">
        <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          <Newspaper className="size-3.5" /> Latest news
        </p>
        {row.headline ? (
          <a href={row.headline.url} target="_blank" rel="noopener noreferrer" className="line-clamp-2 text-[13px] font-semibold text-sky-600 hover:underline dark:text-sky-400">
            {row.headline.headline}
          </a>
        ) : (
          <p className="text-[13px] text-muted-foreground">No news in the last two weeks.</p>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn('font-mono text-lg font-bold', accent && 'text-sky-600 dark:text-sky-400')}>{value}</dd>
    </div>
  );
}

function RolePill({ role }: { role: 'LEADER' | 'SYMPATHY' }) {
  return role === 'LEADER' ? (
    <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/20 px-2 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-500/40 dark:text-amber-300">
      <Crown className="size-3" /> Leader
    </span>
  ) : (
    <span className="rounded-md bg-sky-600/20 px-2 py-0.5 text-xs font-semibold text-sky-800 ring-1 ring-inset ring-sky-500/40 dark:text-sky-200">
      Sympathy
    </span>
  );
}

/** Five bars, filled by the theme's average move (0–25%). */
function HeatBars({ move }: { move: number | null }) {
  const filled = move == null ? 0 : Math.max(1, Math.min(5, Math.ceil(Math.abs(move) / 5)));
  const up = (move ?? 0) >= 0;
  return (
    <span className="flex items-end gap-[2px]" aria-hidden>
      {[0, 1, 2, 3, 4].map((i) => (
        <span
          key={i}
          className={cn(
            'w-[4px] rounded-[1px]',
            ['h-1.5', 'h-2', 'h-2.5', 'h-3', 'h-3.5'][i],
            i < filled ? (up ? 'bg-emerald-500' : 'bg-red-500') : 'bg-muted-foreground/20'
          )}
        />
      ))}
    </span>
  );
}

function IconAction({
  label,
  onClick,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={cn(
        'rounded-md p-1.5 text-muted-foreground transition hover:bg-accent',
        danger ? 'hover:text-red-500' : 'hover:text-card-foreground'
      )}
    >
      {children}
    </button>
  );
}

const clockFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TRADING_TIME_ZONE,
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

/** "● Pre Market · Dec 1, 2026, 04:52:10 ET" -- prices are only as good as their clock. */
function LiveClock({ status }: { status: string | null }) {
  const [now, setNow] = React.useState<Date | null>(null);
  React.useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
        <span className="size-2 rounded-full bg-emerald-500" />
        {status ?? 'Live'}
      </span>
      <span className="font-mono tabular-nums">{now ? `${clockFormat.format(now)} ET` : ''}</span>
    </span>
  );
}
