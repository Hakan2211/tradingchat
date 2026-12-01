import * as React from 'react';
import { useFetcher } from 'react-router';
import { ArrowUpRight, Loader2, Megaphone, RefreshCw } from 'lucide-react';
import { cn } from '#/lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '#/components/ui/dialog';
import { TRADING_TIME_ZONE } from '#/utils/trading-time';
import { DESK_RULES, formatPct, type NewsDeskData } from '#/utils/news/desk-rules';
import { CatalystBadge } from './news-badges';

/**
 * Staff review of the News Desk: every story that passed its requirements,
 * and what it did (or in shadow mode, WOULD have done) with it.
 *
 * The question to answer while reading it: "would I have wanted this pinged
 * into Main?" Too many yeses you would not have sent = tighten the rules; real
 * runners in the SKIPPED pile = loosen them. Only then switch to live.
 */
export function NewsDeskDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const desk = useFetcher<NewsDeskData>();
  const load = desk.load;
  React.useEffect(() => {
    if (open) load('/resources/news-desk');
  }, [open, load]);

  const data = desk.data;
  const [filter, setFilter] = React.useState<'all' | 'post' | 'skip'>('all');
  const decisions = (data?.decisions ?? []).filter((d) =>
    filter === 'all' ? true : filter === 'post' ? d.outcome !== 'SKIPPED' : d.outcome === 'SKIPPED'
  );

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: TRADING_TIME_ZONE }).format(new Date());
  const todays = (data?.decisions ?? []).filter(
    (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TRADING_TIME_ZONE }).format(new Date(d.decidedAt)) === today
  );
  const count = (pred: (d: NewsDeskData['decisions'][number]) => boolean) => todays.filter(pred).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-0 overflow-hidden bg-card p-0 text-card-foreground sm:max-w-3xl">
        <div className="border-b border-border/70 px-6 pb-4 pt-5">
          <div className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-400">
              <Megaphone className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="text-lg font-extrabold">News Desk</DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Which stories get posted into chat, and why.
              </DialogDescription>
            </div>
            {data && <ModeBadge mode={data.mode} />}
            <button
              type="button"
              onClick={() => load('/resources/news-desk')}
              disabled={desk.state !== 'idle'}
              className="mr-6 rounded-md border border-border p-1.5 text-muted-foreground transition hover:text-card-foreground"
              aria-label="Refresh"
            >
              <RefreshCw className={cn('size-3.5', desk.state !== 'idle' && 'animate-spin')} />
            </button>
          </div>

          {data?.mode === 'off' && (
            <p className="mt-3 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
              The desk is off. Set <code className="font-mono">NEWS_DESK_MODE=shadow</code> on the server to
              start recording what it would post, without posting anything.
            </p>
          )}
          {data?.mode === 'shadow' && (
            <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              Shadow mode: nothing is posted. Read this list for a week, then set{' '}
              <code className="font-mono">NEWS_DESK_MODE=live</code>.
            </p>
          )}

          {data && (
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <Stat label={`Main (${data.mainRoom}) today`} value={count((d) => d.tier === 'MAIN')} />
              <Stat
                label={`Flash${data.flashRoom ? ` (${data.flashRoom})` : ' (no room set)'} today`}
                value={count((d) => d.tier === 'FLASH')}
              />
              <Stat label="Skipped today" value={count((d) => d.outcome === 'SKIPPED')} />
            </div>
          )}

          <details className="mt-3 text-xs text-muted-foreground">
            <summary className="cursor-pointer font-medium text-card-foreground">The rules</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>
                Candidate: a ticker, a tradeable catalyst (offering, shelf, reverse split, news halt, FDA,
                M&amp;A, contract, uplisting), score {DESK_RULES.minScoreSmall}+ ({DESK_RULES.minScoreLarge}+
                for large caps), 04:00–20:00 ET, under 30 minutes old.
              </li>
              <li>
                Moving: price {DESK_RULES.minMovePctSmall}%+ since the headline (
                {DESK_RULES.minMovePctLarge}% large caps), or {DESK_RULES.minDayPctSmall}%+ on the day. Read 3
                and 12 minutes after the headline.
              </li>
              <li>
                Main: score {DESK_RULES.mainMinScore}+ and moving, or a small-cap news halt (T1/T2/T12/H10…).
                Flash: the rest that moved, or that could not be priced.
              </li>
              <li>
                Limits: {DESK_RULES.maxMainPerHour} Main and {DESK_RULES.maxFlashPerHour} Flash posts an
                hour; one post per ticker per 30 minutes.
              </li>
            </ul>
          </details>
        </div>

        <div className="flex gap-1 border-b border-border/70 px-6 py-2">
          {(
            [
              ['all', 'All'],
              ['post', 'Posted / would post'],
              ['skip', 'Skipped'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setFilter(value)}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-semibold transition',
                filter === value ? 'bg-sky-100 text-slate-900' : 'text-muted-foreground hover:text-card-foreground'
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="scrollbar-slim min-h-0 flex-1 overflow-y-auto px-3 py-2">
          {!data ? (
            <div className="flex justify-center py-12 text-muted-foreground">
              <Loader2 className="size-5 animate-spin" />
            </div>
          ) : decisions.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              No decisions yet. Candidates are rare by design: expect a handful on a busy morning.
            </p>
          ) : (
            <ul>
              {decisions.map((d) => (
                <li key={d.id} className="flex items-start gap-3 rounded-lg px-3 py-2.5 hover:bg-accent/40">
                  <span className="w-12 shrink-0 pt-0.5 font-mono text-xs font-bold tabular-nums">
                    {timeOf(d.decidedAt)}
                  </span>
                  <OutcomeBadge outcome={d.outcome} tier={d.tier} />
                  <div className="min-w-0 flex-1">
                    <a
                      href={d.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group flex items-start gap-1 text-[13px] font-semibold leading-snug hover:underline"
                    >
                      <span className="font-mono text-sky-600 dark:text-sky-400">${d.ticker}</span>
                      <span className="line-clamp-2">{d.headline}</span>
                      <ArrowUpRight className="mt-0.5 size-3 shrink-0 opacity-0 group-hover:opacity-100" />
                    </a>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      <CatalystBadge catalyst={d.catalyst} />
                      <span>score {d.score}</span>
                      {formatPct(d.dayPct) && <span>day {formatPct(d.dayPct)}</span>}
                      <span className="text-card-foreground/80">{d.reason}</span>
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ModeBadge({ mode }: { mode: NewsDeskData['mode'] }) {
  const styles = {
    off: 'bg-muted text-muted-foreground',
    shadow: 'bg-amber-500/15 text-amber-700 ring-1 ring-inset ring-amber-500/40 dark:text-amber-300',
    live: 'bg-emerald-500/15 text-emerald-700 ring-1 ring-inset ring-emerald-500/40 dark:text-emerald-300',
  } as const;
  return (
    <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide', styles[mode])}>
      {mode}
    </span>
  );
}

function OutcomeBadge({ outcome, tier }: { outcome: string; tier: string | null }) {
  if (outcome === 'SKIPPED') {
    return (
      <span className="w-20 shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-center text-[11px] font-semibold text-muted-foreground">
        Skipped
      </span>
    );
  }
  const main = tier === 'MAIN';
  return (
    <span
      className={cn(
        'w-20 shrink-0 rounded-md px-1.5 py-0.5 text-center text-[11px] font-bold',
        main ? 'bg-emerald-400 text-emerald-950' : 'bg-sky-600 text-white',
        outcome === 'WOULD_POST' && 'opacity-80 outline-1 outline-dashed outline-offset-1 outline-current'
      )}
      title={outcome === 'WOULD_POST' ? 'Shadow mode: would have posted' : 'Posted'}
    >
      {main ? 'Main' : 'Flash'}
    </span>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-muted/60 px-2 py-2">
      <p className="font-mono text-xl font-bold tabular-nums">{value}</p>
      <p className="truncate text-[11px] text-muted-foreground">{label}</p>
    </div>
  );
}

const timeFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TRADING_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
function timeOf(iso: string) {
  return timeFormat.format(new Date(iso));
}
