import * as React from 'react';
import { useFetcher } from 'react-router';
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Database,
  FileText,
  Info,
  Layers,
  Loader2,
  Play,
  Plus,
  Radar,
  RefreshCw,
  TriangleAlert,
  X,
} from 'lucide-react';
import { cn } from '#/lib/utils';
import { TRADING_TIME_ZONE } from '#/utils/trading-time';
import { formatMarketCap } from '#/utils/news/constants';
import {
  DT_REASON_LABELS,
  dilutionTrackerUrl,
  edgarCompanyUrl,
  formatMillions,
  type DtState,
  type TickerIntel,
  type TickerIntelMetered,
} from '#/utils/news/ticker-intel';
import { CapTierBadge } from './news-badges';

/**
 * Everything about one ticker, beside the feed.
 *
 * A headline is a question -- "is this the trade?" -- and the answer is in the
 * float, the cash, the last shelf and what else the name printed this week.
 * The panel puts that next to the story instead of in four other tabs.
 *
 * Two requests. The free half (our own news, DilutionTracker's profile,
 * filings, splits, notes and any S-1 in progress, plus whatever metered data an
 * earlier press already paid for) loads on open. The metered half (float,
 * cash, dilution rating, shares) waits for the button, because it spends the
 * community's shared monthly DilutionTracker allowance.
 */
export function NewsTickerPanel({
  ticker,
  canCurate,
  onClose,
  onCurate,
  onViewAllNews,
}: {
  ticker: string;
  canCurate: boolean;
  onClose: () => void;
  onCurate: (mode: 'scanner' | 'theme', ticker: string) => void;
  /** Filter the feed down to this ticker. */
  onViewAllNews: (ticker: string) => void;
}) {
  const intel = useFetcher<TickerIntel>();
  const metered = useFetcher<TickerIntelMetered>();

  const loadIntel = intel.load;
  React.useEffect(() => {
    loadIntel(`/resources/ticker-intel?ticker=${encodeURIComponent(ticker)}`);
  }, [ticker, loadIntel]);

  const data = intel.data?.ticker === ticker ? intel.data : null;
  const snapshot =
    (metered.data?.ticker === ticker ? metered.data : null) ?? data?.dt.metered ?? null;
  const loadMetered = () =>
    metered.load(`/resources/ticker-intel?ticker=${encodeURIComponent(ticker)}&metered=1`);

  const profile = data?.dt.profile.data ?? null;
  const companyName = profile?.companyName ?? data?.company.name ?? null;
  const exchange = profile?.exchange ?? (data?.company.exchange !== 'UNKNOWN' ? data?.company.exchange : null);
  const sectorLine = [profile?.sector, profile?.industry].filter(Boolean).join(' • ');

  return (
    <div className="flex h-full min-h-0 flex-col bg-card text-card-foreground">
      <div className="scrollbar-slim min-h-0 flex-1 overflow-y-auto">
        <div className="px-5 pb-6 pt-5">
          {/* Header */}
          <div className="flex items-start gap-3">
            <h2 className="min-w-0 flex-1 truncate font-mono text-[28px] font-extrabold leading-none tracking-tight text-sky-600 dark:text-sky-400">
              {ticker}
            </h2>
            {data && <CapTierBadge marketCap={data.company.marketCap} />}
            <button
              type="button"
              onClick={onClose}
              className="-mr-1 rounded-md p-1 text-muted-foreground transition hover:bg-accent hover:text-card-foreground"
              aria-label="Close ticker panel"
              title="Close (Esc)"
            >
              <X className="size-4" />
            </button>
          </div>
          <p className="mt-2 truncate text-[15px] font-semibold">
            {companyName ?? (data ? 'Unknown company' : ' ')}
          </p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {[ticker, exchange, sectorLine].filter(Boolean).join('  |  ')}
          </p>

          {!data ? (
            <PanelSkeleton />
          ) : (
            <div className="mt-4 space-y-5">
              {(data.community.onScanner || data.community.themes.length > 0) && (
                <div className="flex flex-wrap gap-1.5">
                  {data.community.onScanner && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                      <Radar className="size-3" /> On Scanner
                    </span>
                  )}
                  {data.community.themes.map((theme) => (
                    <span
                      key={theme}
                      className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-2.5 py-1 text-xs font-medium text-violet-700 dark:text-violet-300"
                    >
                      <Layers className="size-3" /> {theme}
                    </span>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <OutlineLink href={dilutionTrackerUrl(ticker)} icon={<Layers className="size-4" />}>
                  DilutionTracker
                </OutlineLink>
                <OutlineLink
                  href={edgarCompanyUrl(data.company.cik, ticker)}
                  icon={<FileText className="size-4" />}
                >
                  EDGAR
                </OutlineLink>
                {canCurate && (
                  <>
                    <button
                      type="button"
                      onClick={() => onCurate('scanner', ticker)}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-emerald-400 text-[13px] font-bold text-emerald-950 transition hover:bg-emerald-300"
                    >
                      <Play className="size-3.5 fill-current" /> Send to Scanner
                    </button>
                    <button
                      type="button"
                      onClick={() => onCurate('theme', ticker)}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border text-[13px] font-semibold transition hover:bg-accent"
                    >
                      <Plus className="size-4" /> Add to Theme
                    </button>
                  </>
                )}
              </div>

              {data.dt.pendingS1 && <PendingS1Card s1={data.dt.pendingS1} />}

              <DilutionSnapshot
                enabled={data.dt.enabled}
                snapshot={snapshot}
                loading={metered.state !== 'idle'}
                onLoad={loadMetered}
              />

              <Section
                title="Latest news"
                action={
                  data.news.length > 0 ? (
                    <ViewAll onClick={() => onViewAllNews(ticker)}>View all</ViewAll>
                  ) : null
                }
              >
                {data.news.length === 0 ? (
                  <EmptyLine>Nothing in the feed for {ticker} yet.</EmptyLine>
                ) : (
                  <ul className="space-y-1">
                    {data.news.slice(0, 5).map((item) => (
                      <li key={item.id}>
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group flex items-start gap-2.5 rounded-lg px-1 py-1.5 transition hover:bg-accent/60"
                        >
                          <span className="w-10 shrink-0 font-mono text-xs font-bold tabular-nums">
                            {shortTime(item.publishedAt)}
                          </span>
                          <span className="w-[3px] self-stretch rounded-full bg-amber-500" />
                          <span className="line-clamp-2 min-w-0 flex-1 text-[13px] font-medium leading-snug">
                            {item.headline}
                          </span>
                          <span className="hidden shrink-0 text-[11px] text-muted-foreground sm:block">
                            {item.feedName.replace(/\s*\(.*\)$/, '')}
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>

              <FilingsSection data={data} ticker={ticker} />

              <Section
                title="Splits"
                action={
                  data.dt.splits.data.length > 0 ? (
                    <ViewAll href={dilutionTrackerUrl(ticker)}>View all</ViewAll>
                  ) : null
                }
              >
                {data.dt.splits.data.length === 0 ? (
                  <div className="flex items-center gap-3 rounded-lg bg-muted/60 px-3 py-2 text-xs">
                    <span className="text-muted-foreground">—</span> None recent
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-lg border border-border/70">
                    {data.dt.splits.data.map((split, i) => (
                      <div
                        key={i}
                        className="flex items-center gap-3 border-b border-border/50 px-3 py-1.5 text-xs last:border-0"
                      >
                        <span className="w-28 font-mono tabular-nums text-muted-foreground">
                          {split.date ? calendarDay(split.date) : '—'}
                        </span>
                        <span className="font-semibold">{split.ratio ?? 'Ratio TBD'}</span>
                        <span
                          className={cn(
                            'ml-auto',
                            split.status === 'completed'
                              ? 'text-muted-foreground'
                              : 'font-semibold text-red-600 dark:text-red-400'
                          )}
                        >
                          {humanStatus(split.status)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </Section>

              {data.dt.developments.data.length > 0 && (
                <Section title="DilutionTracker notes">
                  <ul className="space-y-3">
                    {data.dt.developments.data.slice(0, 3).map((dev) => (
                      <li key={dev.id} className="text-[13px] leading-relaxed">
                        <span className="mb-0.5 block font-mono text-[11px] text-muted-foreground">
                          {shortDate(dev.publishedAt)}
                        </span>
                        <ClampText text={dev.text} />
                      </li>
                    ))}
                  </ul>
                </Section>
              )}

              <Section title="Company profile">
                <dl className="grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-1.5 text-xs">
                  <ProfileRow label="Sector" value={profile?.sector} />
                  <ProfileRow label="Industry" value={profile?.industry} />
                  <ProfileRow label="Market cap" value={formatMarketCap(data.company.marketCap)} />
                  <ProfileRow
                    label="Shares out."
                    value={
                      snapshot?.shares.data?.currentMillions != null
                        ? `≈ ${formatMillions(snapshot.shares.data.currentMillions)}`
                        : null
                    }
                  />
                  <ProfileRow
                    label="Headquarters"
                    value={[profile?.usState, profile?.country].filter(Boolean).join(', ') || null}
                  />
                </dl>
                {profile?.isDelisted && (
                  <p className="mt-2 text-xs font-semibold text-red-600 dark:text-red-400">Delisted</p>
                )}
                {profile?.description && (
                  <div className="mt-3 text-[13px] leading-relaxed">
                    <ClampText text={profile.description} />
                  </div>
                )}
                {profile?.website && (
                  <a
                    href={/^https?:\/\//.test(profile.website) ? profile.website : `https://${profile.website}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-sky-600 hover:underline dark:text-sky-400"
                  >
                    {profile.website.replace(/^https?:\/\//, '')}
                    <ArrowUpRight className="size-3" />
                  </a>
                )}
                {!profile && data.dt.enabled && data.dt.profile.status.state === 'not_found' && (
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    {ticker} is outside DilutionTracker's coverage.
                  </p>
                )}
              </Section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// --- Dilution snapshot ------------------------------------------------------

const RISK_HIGH = /high/i;

function DilutionSnapshot({
  enabled,
  snapshot,
  loading,
  onLoad,
}: {
  enabled: boolean;
  snapshot: TickerIntelMetered | null;
  loading: boolean;
  onLoad: () => void;
}) {
  const header = (
    <div className="flex items-start gap-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <Database className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-bold">Dilution snapshot</p>
        <p className="text-[11px] leading-snug text-muted-foreground">
          {snapshot
            ? 'Float, cash runway and dilution risk from DilutionTracker.'
            : enabled
            ? 'Float, cash runway and dilution risk. Uses the shared monthly allowance; free if someone already loaded it.'
            : DT_REASON_LABELS.no_key}
        </p>
      </div>
      {snapshot && (
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <CheckCircle2 className="size-3.5 text-emerald-500" />
            {relativeTime(snapshot.loadedAt)}
          </span>
          <button
            type="button"
            onClick={onLoad}
            disabled={loading}
            title="Refresh"
            aria-label="Refresh dilution data"
            className="rounded-md border border-border p-1 text-muted-foreground transition hover:text-card-foreground disabled:opacity-50"
          >
            <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
          </button>
        </div>
      )}
    </div>
  );

  if (!snapshot) {
    return (
      <button
        type="button"
        disabled={!enabled || loading}
        onClick={onLoad}
        className="block w-full rounded-xl border border-dashed border-border p-3 text-left transition enabled:hover:border-sky-500/60 enabled:hover:bg-sky-500/5 disabled:cursor-default"
      >
        {header}
        {enabled && (
          <span className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-lg bg-sky-600 px-3 text-[12px] font-semibold text-white">
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <Database className="size-3.5" />}
            Load dilution data
          </span>
        )}
      </button>
    );
  }

  const runway = snapshot.cash.data?.runwayMonths ?? null;
  const risk = snapshot.rating.data?.overall ?? null;
  const shares = snapshot.shares.data;
  const tiles: Tile[] = [
    {
      label: 'Float',
      hint: 'Shares freely tradable, per DilutionTracker',
      value: formatMillions(snapshot.float.millions),
      status: snapshot.float.status,
    },
    {
      label: 'Est. cash',
      hint: 'Estimated cash today: last reported cash minus the burn since',
      value: formatMillions(snapshot.cash.data?.estCashMillions, '$'),
      status: snapshot.cash.status,
    },
    {
      label: 'Runway',
      hint: 'Months of cash left at the current burn',
      value: runway == null ? null : runway >= 60 ? 'Cash +' : `${runway.toFixed(1)} mo`,
      bad: runway != null && runway < 6,
      status: snapshot.cash.status,
    },
    {
      label: 'Dilution risk',
      hint: "DilutionTracker's overall rating: offering ability, overhead supply, history, cash need",
      value: risk,
      bad: risk != null && RISK_HIGH.test(risk),
      status: snapshot.rating.status,
    },
  ];

  return (
    <div className="rounded-xl border border-border/70 bg-muted/20 p-3">
      {header}
      <div className="mt-3 grid grid-cols-2 gap-2">
        {tiles.map((tile) => (
          <SnapshotTile key={tile.label} tile={tile} />
        ))}
      </div>
      {snapshot.rating.data && (
        <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
          {(
            [
              ['Offering ability', snapshot.rating.data.offeringAbility],
              ['Overhead supply', snapshot.rating.data.overheadSupply],
              ['Dilution history', snapshot.rating.data.historicalDilution],
              ['Cash need', snapshot.rating.data.cashNeed],
            ] as const
          )
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label} className="flex justify-between gap-2">
                <span className="text-muted-foreground">{label}</span>
                <span className={cn('font-semibold', RISK_HIGH.test(value!) && 'text-red-600 dark:text-red-400')}>
                  {value}
                </span>
              </div>
            ))}
        </div>
      )}
      {shares && shares.dilutionByInstrument.length > 0 && (
        <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
          <span className="font-semibold text-card-foreground">
            {formatMillions(shares.fullyDilutedMillions)} fully diluted
          </span>{' '}
          vs {formatMillions(shares.currentMillions)} out —{' '}
          {shares.dilutionByInstrument
            .map((row) => `${row.label} ${formatMillions(row.millions)}`)
            .join(' · ')}
        </p>
      )}
    </div>
  );
}

type Tile = {
  label: string;
  hint: string;
  value: string | null;
  bad?: boolean;
  status: DtState;
};

function SnapshotTile({ tile }: { tile: Tile }) {
  const unavailable = tile.status.state === 'unavailable';
  return (
    <div
      className={cn(
        'rounded-lg border px-2.5 py-2',
        tile.bad
          ? 'border-red-500/60 bg-red-500/10 text-red-700 dark:bg-red-950/50 dark:text-red-400'
          : 'border-border/80 bg-card'
      )}
      title={unavailable ? DT_REASON_LABELS[(tile.status as { reason: string }).reason] : undefined}
    >
      <p className="flex items-center gap-1 text-[11px] font-medium opacity-80">
        {tile.label}
        <span title={tile.hint}>
          <Info className="size-3" />
        </span>
      </p>
      <p className="mt-0.5 truncate font-mono text-2xl font-bold tabular-nums">
        {tile.value ?? (unavailable ? '?' : '—')}
      </p>
    </div>
  );
}

function PendingS1Card({ s1 }: { s1: NonNullable<TickerIntel['dt']['pendingS1']> }) {
  const facts = [
    s1.dealSizeUsd != null ? `${formatMillions(s1.dealSizeUsd / 1e6, '$')} deal` : null,
    s1.floatBeforeMillions != null ? `${formatMillions(s1.floatBeforeMillions)} float before` : null,
    s1.warrantCoverage ? `${Math.round(s1.warrantCoverage * 100)}% warrant coverage` : null,
    s1.underwriter && s1.underwriter !== 'None' ? s1.underwriter : null,
  ].filter(Boolean);
  return (
    <div className="flex gap-3 rounded-xl border border-red-500/50 bg-red-500/10 p-3">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400" />
      <div className="min-w-0 text-[13px]">
        <p className="font-bold text-red-700 dark:text-red-300">
          S-1 offering in progress
          {s1.initiatedAt && (
            <span className="ml-1.5 font-normal text-red-700/70 dark:text-red-300/70">
              since {calendarDay(s1.initiatedAt)}
            </span>
          )}
        </p>
        {facts.length > 0 && <p className="mt-0.5 text-xs text-red-800/80 dark:text-red-200/80">{facts.join(' · ')}</p>}
      </div>
    </div>
  );
}

// --- Filings ----------------------------------------------------------------

function FilingsSection({ data, ticker }: { data: TickerIntel; ticker: string }) {
  // DilutionTracker's SEC search when it answered; otherwise the EDGAR rows
  // this app ingested itself, which are always there.
  const rows =
    data.dt.filings.data.length > 0
      ? data.dt.filings.data.map((f) => ({
          id: f.id,
          form: f.form,
          date: f.filedAt,
          description: f.description,
          url: f.url ?? edgarCompanyUrl(data.company.cik, ticker),
        }))
      : data.news
          .filter((item) => item.feedKey === 'sec-edgar')
          .map((item) => ({
            id: item.id,
            form: item.formType,
            date: item.publishedAt,
            description: item.headline,
            url: item.url,
          }));

  return (
    <Section
      title="SEC filings"
      action={<ViewAll href={edgarCompanyUrl(data.company.cik, ticker)}>View all</ViewAll>}
    >
      {rows.length === 0 ? (
        <EmptyLine>No recent filings on file.</EmptyLine>
      ) : (
        <div className="overflow-hidden rounded-lg border border-border/70">
          <div className="grid grid-cols-[6.5rem_4.5rem_1fr] gap-2 border-b border-border/70 bg-muted/50 px-3 py-1.5 text-[11px] font-medium text-muted-foreground">
            <span>Filed (ET)</span>
            <span>Form</span>
            <span>Description</span>
          </div>
          {rows.slice(0, 6).map((row) => {
            const dilutive = row.form ? /^(424B|S-1|S-3|F-1|F-3)/i.test(row.form) : false;
            return (
              <a
                key={row.id}
                href={row.url}
                target="_blank"
                rel="noopener noreferrer"
                className="grid grid-cols-[6.5rem_4.5rem_1fr] items-center gap-2 border-b border-border/40 px-3 py-1.5 text-xs transition last:border-0 hover:bg-accent/50"
              >
                <span className="font-mono tabular-nums text-muted-foreground">
                  {row.date ? shortDateTime(row.date) : '—'}
                </span>
                <span
                  className={cn(
                    'truncate font-mono font-bold',
                    dilutive ? 'text-red-600 dark:text-red-400' : 'text-card-foreground'
                  )}
                >
                  {row.form ?? '—'}
                </span>
                <span className="truncate">{row.description ?? ''}</span>
              </a>
            );
          })}
        </div>
      )}
    </Section>
  );
}

// --- Small pieces -----------------------------------------------------------

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[15px] font-bold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function ViewAll({
  href,
  onClick,
  children,
}: {
  href?: string;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  const className =
    'inline-flex items-center gap-1 text-xs font-semibold text-sky-600 hover:underline dark:text-sky-400';
  if (href)
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
        {children} <ArrowRight className="size-3" />
      </a>
    );
  return (
    <button type="button" onClick={onClick} className={className}>
      {children} <ArrowRight className="size-3" />
    </button>
  );
}

function OutlineLink({
  href,
  icon,
  children,
}: {
  href: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border text-[13px] font-semibold transition hover:border-sky-500/50 hover:bg-accent"
    >
      {icon}
      {children}
      <ArrowUpRight className="size-3.5" />
    </a>
  );
}

function ProfileRow({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="truncate font-medium">{value || '—'}</dd>
    </>
  );
}

function EmptyLine({ children }: { children: React.ReactNode }) {
  return <p className="text-[13px] text-muted-foreground">{children}</p>;
}

function ClampText({ text }: { text: string }) {
  const [open, setOpen] = React.useState(false);
  const long = text.length > 260;
  return (
    <span>
      <span className={cn(!open && long && 'line-clamp-4')}>{text}</span>
      {long && (
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="mt-0.5 text-xs font-semibold text-sky-600 hover:underline dark:text-sky-400"
        >
          {open ? 'Less' : 'More'}
        </button>
      )}
    </span>
  );
}

function PanelSkeleton() {
  return (
    <div className="mt-4 space-y-4" aria-busy>
      {[84, 96, 120, 160, 140].map((h, i) => (
        <div key={i} className="animate-pulse rounded-xl bg-muted/60" style={{ height: h }} />
      ))}
    </div>
  );
}

const timeFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TRADING_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const dateTimeFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TRADING_TIME_ZONE,
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const dateFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TRADING_TIME_ZONE,
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});
/**
 * Split and S-1 dates are calendar DAYS that DilutionTracker sends as UTC
 * midnight (2026-11-27T00:00Z). Read in ET that is the evening before, so a
 * day-precision date is formatted in UTC instead.
 */
const dayFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

function shortTime(iso: string): string {
  return timeFormat.format(new Date(iso));
}
function shortDateTime(iso: string): string {
  return dateTimeFormat.format(new Date(iso));
}
function calendarDay(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : dayFormat.format(d);
}
function shortDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : dateFormat.format(d);
}

function relativeTime(iso: string | null): string {
  if (!iso) return 'Loaded';
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 2) return 'Loaded just now';
  if (minutes < 60) return `Loaded ${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `Loaded ${hours}h ago`;
  return `Loaded ${Math.round(hours / 24)}d ago`;
}

function humanStatus(status: string): string {
  return status.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
}
