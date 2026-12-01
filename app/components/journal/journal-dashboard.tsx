import * as React from 'react';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChevronLeft, ChevronRight, Info } from 'lucide-react';
import { cn } from '#/lib/utils';
import {
  costlyMistakes,
  dailyPnl,
  equityCurve,
  etDayKey,
  money,
  pct,
  pnlBySetup,
  pnlByTimeOfDay,
  type Bucket,
  type JournalStats,
  type JournalTrade,
} from '#/utils/journal/stats';

/* ------------------------------------------------------------------ KPIs */

export function KpiRow({ stats }: { stats: JournalStats }) {
  const pf =
    stats.profitFactor == null
      ? '—'
      : stats.profitFactor === Infinity
      ? '∞'
      : stats.profitFactor.toFixed(1);
  return (
    <div className="grid grid-cols-2 gap-3 @xl:grid-cols-3 @5xl:grid-cols-6">
      <Kpi
        label="Net P&L"
        hint="Sum of P&L for trades in this range"
        value={money(stats.netPnl, { sign: true })}
        tone={stats.netPnl > 0 ? 'good' : stats.netPnl < 0 ? 'bad' : undefined}
        sub={`${stats.count} trade${stats.count === 1 ? '' : 's'}`}
      />
      <Kpi
        label="Win rate"
        hint="Winning trades / all trades"
        value={stats.winRate == null ? '—' : `${Math.round(stats.winRate)}%`}
        sub={`${stats.wins} / ${stats.count} trades`}
      />
      <Kpi
        label="Profit factor"
        hint="Gross wins ÷ gross losses. Above 1.5 is healthy."
        value={pf}
        sub={`${money(stats.grossWin)} / ${money(stats.grossLoss)}`}
      />
      <Kpi
        label="Avg win / Avg loss"
        hint="Average winning trade vs average losing trade"
        compact
        value={
          <>
            <span className="text-emerald-500 dark:text-emerald-400">{money(stats.avgWin)}</span>
            <span className="text-muted-foreground"> / </span>
            <span className="text-red-500 dark:text-red-400">{money(stats.avgLoss)}</span>
          </>
        }
      />
      <Kpi
        label="Expectancy"
        hint="Average P&L per trade: what the next trade is worth, on your record"
        value={money(stats.expectancy, { sign: true })}
        tone={(stats.expectancy ?? 0) > 0 ? 'good' : (stats.expectancy ?? 0) < 0 ? 'bad' : undefined}
        sub="per trade"
      />
      <Kpi label="Trades" hint="Trades in this range" value={String(stats.count)} />
    </div>
  );
}

function Kpi({
  label,
  hint,
  value,
  sub,
  tone,
  compact,
}: {
  label: string;
  hint: string;
  value: React.ReactNode;
  sub?: string;
  tone?: 'good' | 'bad';
  /** Two numbers in one tile: smaller type so both fit. */
  compact?: boolean;
}) {
  return (
    <div className="rounded-xl border border-border/70 bg-card px-4 py-3">
      <p className="flex items-center gap-1 text-[13px] font-semibold">
        {label}
        <span title={hint} className="text-muted-foreground">
          <Info className="size-3" />
        </span>
      </p>
      <p
        className={cn(
          'mt-1.5 truncate font-mono font-bold leading-none tabular-nums tracking-tight',
          compact ? 'text-[19px] leading-[26px]' : 'text-[26px]',
          tone === 'good' && 'text-emerald-500 dark:text-emerald-400',
          tone === 'bad' && 'text-red-500 dark:text-red-400'
        )}
      >
        {value}
      </p>
      {sub && <p className="mt-1.5 truncate text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

/* -------------------------------------------------------- Equity curve */

const dayLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function EquityCurveCard({ trades, netPnl }: { trades: JournalTrade[]; netPnl: number }) {
  const points = React.useMemo(() => equityCurve(trades), [trades]);
  const up = netPnl >= 0;
  return (
    <Card
      title="Equity curve"
      hint="Cumulative P&L, day by day"
      right={
        <span className="text-xs text-muted-foreground">
          Net P&L:{' '}
          <span className={cn('font-mono font-bold', up ? 'text-emerald-500' : 'text-red-500')}>
            {money(netPnl, { sign: true })}
          </span>
        </span>
      }
    >
      {points.length < 2 ? (
        <Empty>Log two or more days of trades to draw the curve.</Empty>
      ) : (
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="equityFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={up ? '#22c55e' : '#ef4444'} stopOpacity={0.45} />
                  <stop offset="100%" stopColor={up ? '#22c55e' : '#ef4444'} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="day"
                tickFormatter={(d: string) => dayLabel.format(new Date(`${d}T00:00:00Z`))}
                tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                axisLine={false}
                tickLine={false}
                minTickGap={24}
              />
              <YAxis
                tickFormatter={(v: number) => money(v)}
                tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                axisLine={false}
                tickLine={false}
                width={64}
              />
              <Tooltip
                cursor={{ stroke: 'var(--border)' }}
                contentStyle={{
                  background: 'var(--popover)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  fontSize: 12,
                  color: 'var(--popover-foreground)',
                }}
                labelFormatter={(d: string) => dayLabel.format(new Date(`${d}T00:00:00Z`))}
                formatter={(v: number) => [money(v, { sign: true }), 'Equity']}
              />
              <Area
                type="monotone"
                dataKey="equity"
                stroke={up ? '#22c55e' : '#ef4444'}
                strokeWidth={2}
                fill="url(#equityFill)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

/* ---------------------------------------------------- Daily P&L calendar */

const monthTitle = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export function PnlCalendarCard({
  trades,
  onPickDay,
}: {
  /** All trades, not just the range: the calendar has its own month. */
  trades: JournalTrade[];
  onPickDay?: (dayKey: string) => void;
}) {
  const byDay = React.useMemo(() => dailyPnl(trades), [trades]);
  // Open on the month of the newest trade -- opening on an empty current
  // month makes a journal look abandoned.
  const [month, setMonth] = React.useState(() => {
    const newest = trades.reduce<string | null>(
      (max, t) => (max === null || t.tradeDate > max ? t.tradeDate : max),
      null
    );
    return etDayKey(newest ?? new Date()).slice(0, 7);
  });
  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = first.getUTCDay(); // Sunday-first, like the mock
  const cells: (string | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`),
  ];
  while (cells.length % 7) cells.push(null);
  const max = Math.max(1, ...[...byDay.values()].map((d) => Math.abs(d.pnl)));
  const shift = (delta: number) => {
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setMonth(d.toISOString().slice(0, 7));
  };

  return (
    <Card
      title={`Daily P&L — ${monthTitle.format(first)}`}
      right={
        <span className="flex gap-1">
          <IconButton label="Previous month" onClick={() => shift(-1)}>
            <ChevronLeft className="size-4" />
          </IconButton>
          <IconButton label="Next month" onClick={() => shift(1)}>
            <ChevronRight className="size-4" />
          </IconButton>
        </span>
      }
    >
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-muted-foreground">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
          <span key={d} className="pb-1">
            {d}
          </span>
        ))}
        {cells.map((key, i) => {
          if (!key) return <span key={i} />;
          const day = byDay.get(key);
          const strength = day ? Math.min(1, Math.abs(day.pnl) / max) : 0;
          const positive = (day?.pnl ?? 0) >= 0;
          return (
            <button
              key={key}
              type="button"
              disabled={!day}
              onClick={() => day && onPickDay?.(key)}
              title={day ? `${day.count} trade${day.count === 1 ? '' : 's'}` : undefined}
              className={cn(
                'flex h-11 flex-col items-center justify-center rounded-md border text-[11px] transition',
                day
                  ? positive
                    ? 'border-emerald-500/50 text-emerald-700 hover:brightness-110 dark:text-emerald-300'
                    : 'border-red-500/50 text-red-700 hover:brightness-110 dark:text-red-300'
                  : 'border-border/50 text-muted-foreground/70'
              )}
              style={
                day
                  ? {
                      background: positive
                        ? `rgba(34,197,94,${0.12 + strength * 0.38})`
                        : `rgba(239,68,68,${0.12 + strength * 0.38})`,
                    }
                  : undefined
              }
            >
              <span className={cn('leading-none', day && 'font-semibold text-card-foreground')}>
                {Number(key.slice(8))}
              </span>
              {day && (
                <span className="mt-0.5 font-mono text-[10px] font-bold leading-none">
                  {money(day.pnl, { sign: true })}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------- Insights */

export function InsightsRow({ trades }: { trades: JournalTrade[] }) {
  const setups = React.useMemo(() => pnlBySetup(trades), [trades]);
  const mistakes = React.useMemo(() => costlyMistakes(trades).filter((b) => b.pnl < 0), [trades]);
  const times = React.useMemo(() => pnlByTimeOfDay(trades), [trades]);
  const bestTime = times.length ? times.reduce((a, b) => (b.pnl > a.pnl ? b : a)) : null;

  return (
    <div className="grid gap-3 @4xl:grid-cols-3">
      <Card title="P&L by setup" hint="Tag trades with a setup to see which ones pay">
        {setups.length === 0 ? (
          <Empty>Tag your trades with a setup (Breakout, Dip Buy…) to see this.</Empty>
        ) : (
          <BarList buckets={setups} />
        )}
      </Card>
      <Card title="Most costly mistakes" hint="Mistake tags, by the P&L lost on those trades">
        {mistakes.length === 0 ? (
          <Empty>No mistake tags on losing trades in this range. Keep it that way.</Empty>
        ) : (
          <ul className="space-y-1.5">
            {mistakes.slice(0, 5).map((b, i) => (
              <li
                key={b.label}
                className={cn(
                  'flex items-center justify-between rounded-md px-3 py-2 text-[13px]',
                  i === 0 ? 'bg-red-500/15 ring-1 ring-inset ring-red-500/40' : 'bg-muted/40'
                )}
              >
                <span className="font-semibold">{b.label}:</span>
                <span className="font-mono text-red-600 dark:text-red-400">
                  {money(b.pnl)} <span className="text-muted-foreground">over {b.count} trade{b.count === 1 ? '' : 's'}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Best time of day" hint="P&L by when you entered (ET)">
        {times.length === 0 ? (
          <Empty>Log trades with an entry time to see this.</Empty>
        ) : (
          <ul className="space-y-1">
            {times.map((b) => (
              <li
                key={b.label}
                className={cn(
                  'flex items-center justify-between rounded-md px-3 py-1.5 text-[13px]',
                  b === bestTime && b.pnl > 0 && 'bg-emerald-500/15 ring-1 ring-inset ring-emerald-500/40'
                )}
              >
                <span className="font-mono">{b.label}</span>
                <span className={cn('font-mono font-semibold', b.pnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400')}>
                  {money(b.pnl, { sign: true })} <span className="text-muted-foreground">({pct(b.share)})</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function BarList({ buckets }: { buckets: Bucket[] }) {
  const max = Math.max(1, ...buckets.map((b) => Math.abs(b.pnl)));
  return (
    <ul className="space-y-2">
      {buckets.slice(0, 7).map((b) => (
        <li key={b.label} className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-3 text-[13px]">
          <span className="truncate">{b.label}</span>
          <span className="h-2.5 overflow-hidden rounded-sm bg-muted/50">
            <span
              className={cn('block h-full rounded-sm', b.pnl >= 0 ? 'bg-emerald-500' : 'bg-red-500')}
              style={{ width: `${(Math.abs(b.pnl) / max) * 100}%` }}
            />
          </span>
          <span className={cn('font-mono text-xs font-semibold', b.pnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400')}>
            {money(b.pnl, { sign: true })}
          </span>
        </li>
      ))}
    </ul>
  );
}

/* ---------------------------------------------------------------- Bits */

export function Card({
  title,
  hint,
  right,
  children,
  className,
}: {
  title: string;
  hint?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('rounded-xl border border-border/70 bg-card p-4', className)}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1 text-[15px] font-bold">
          {title}
          {hint && (
            <span title={hint} className="text-muted-foreground">
              <Info className="size-3" />
            </span>
          )}
        </h2>
        {right}
      </div>
      {children}
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-6 text-center text-[13px] text-muted-foreground">{children}</p>;
}

function IconButton({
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
      onClick={onClick}
      aria-label={label}
      className="rounded-md p-1 text-muted-foreground transition hover:bg-accent hover:text-card-foreground"
    >
      {children}
    </button>
  );
}
