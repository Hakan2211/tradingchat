import * as React from 'react';
import { Link, useFetcher, useSearchParams } from 'react-router';
import {
  BarChart3,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Pencil,
  Plus,
  Radar,
  Trash2,
  Trophy,
} from 'lucide-react';
import { cn } from '#/lib/utils';
import { useLiveQuotes } from '#/hooks/use-live-quotes';
import { formatPrice, formatVolume, type Quote } from '#/utils/quote-types';
import { formatLevels, parseLevels, type Levels } from '#/utils/scanner-levels';
import { getUserImagePath } from '#/utils/misc';
import { CatalystBadge, TickerChip } from '#/components/news/news-badges';
import { Avatar, AvatarFallback, AvatarImage } from '#/components/ui/avatar';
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
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '#/components/ui/dropdown-menu';
import { ScannerEntryForm, type ScannerEntryData } from './scanner-entry-form';

type Status = 'WATCHING' | 'PLAYED_OUT' | 'DIDNT_PLAY_OUT';
type Entry = {
  id: string;
  ticker: string;
  targetDate: string;
  volume: string | null;
  description: string;
  setupType: string | null;
  status: Status;
  outcomeNotes: string | null;
  executionGapNotes: string | null;
  priceLevels: string | null;
  createdBy: { id: string; name: string | null; username: string | null; image: { id: string } | null };
};
type Headline = { headline: string; url: string; catalyst: string; publishedAt: string };

const STATUS: Record<Status, { label: string; cls: string; dot: string }> = {
  WATCHING: { label: 'Watching', cls: 'bg-amber-500/15 text-amber-700 ring-amber-500/50 dark:text-amber-300', dot: 'bg-amber-500' },
  PLAYED_OUT: { label: 'Played out', cls: 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/50 dark:text-emerald-300', dot: 'bg-emerald-500' },
  DIDNT_PLAY_OUT: { label: "Didn't play out", cls: 'bg-muted text-muted-foreground ring-border', dot: 'bg-muted-foreground' },
};

/** Setup-type pill colours, by keyword; unknown setups get a neutral pill. */
function setupTone(setup: string): string {
  const s = setup.toLowerCase();
  if (s.includes('gap')) return 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/40 dark:text-emerald-300';
  if (s.includes('inside')) return 'bg-sky-500/15 text-sky-700 ring-sky-500/40 dark:text-sky-300';
  if (s.includes('dip')) return 'bg-teal-500/15 text-teal-700 ring-teal-500/40 dark:text-teal-300';
  if (s.includes('liquid')) return 'bg-violet-500/15 text-violet-700 ring-violet-500/40 dark:text-violet-300';
  if (s.includes('break')) return 'bg-amber-500/15 text-amber-700 ring-amber-500/40 dark:text-amber-300';
  return 'bg-muted text-card-foreground ring-border';
}

const dayKeyOf = (iso: string) => iso.slice(0, 10);
const longDay = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthTitle = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

function shiftDay(day: string, delta: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function pctText(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return '';
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;
}

export function ScannerBoard({
  entries,
  day,
  today,
  canEdit,
  quotes: initialQuotes,
  headlines,
  caps,
}: {
  entries: Entry[];
  day: string;
  today: string;
  canEdit: boolean;
  quotes: Record<string, Quote>;
  headlines: Record<string, Headline>;
  caps: Record<string, number | null>;
}) {
  const [, setSearchParams] = useSearchParams();
  const goTo = (next: string) => setSearchParams(next === today ? {} : { date: next }, { preventScrollReset: true });

  const dayEntries = entries.filter((e) => dayKeyOf(e.targetDate) === day);
  const quotes = useLiveQuotes(dayEntries.map((e) => e.ticker.toUpperCase()), initialQuotes);
  const [expanded, setExpanded] = React.useState<string | null>(dayEntries[0]?.id ?? null);
  React.useEffect(() => setExpanded(null), [day]);

  const [form, setForm] = React.useState<{ open: boolean; data: ScannerEntryData | null }>({ open: false, data: null });
  const [confirmDelete, setConfirmDelete] = React.useState<Entry | null>(null);
  const mutate = useFetcher();

  const counts = (list: Entry[]) => ({
    watching: list.filter((e) => e.status === 'WATCHING').length,
    played: list.filter((e) => e.status === 'PLAYED_OUT').length,
    didnt: list.filter((e) => e.status === 'DIDNT_PLAY_OUT').length,
  });
  const dayCounts = counts(dayEntries);
  const datesWithEntries = React.useMemo(() => new Set(entries.map((e) => dayKeyOf(e.targetDate))), [entries]);
  const latestDay = entries[0] ? dayKeyOf(entries[0].targetDate) : null;

  const editEntry = (e: Entry) =>
    setForm({
      open: true,
      data: {
        id: e.id,
        ticker: e.ticker,
        targetDate: e.targetDate,
        volume: e.volume,
        description: e.description,
        setupType: e.setupType,
        status: e.status,
        outcomeNotes: e.outcomeNotes,
        executionGapNotes: e.executionGapNotes,
        priceLevels: e.priceLevels,
      },
    });
  const setStatus = (e: Entry, status: Status) =>
    mutate.submit({ intent: 'updateStatus', id: e.id, status }, { method: 'post', action: '/resources/scanner' });

  return (
    <div className="scrollbar-slim h-full min-h-0 overflow-y-auto bg-card text-card-foreground">
      <div className="@container px-4 pb-10 pt-5 md:px-6">
        <header className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-extrabold tracking-tight">Scanner</h1>
          <div className="flex items-center gap-1 rounded-lg border border-border p-0.5">
            <DayButton label="Previous day" onClick={() => goTo(shiftDay(day, -1))}>
              <ChevronLeft className="size-4" />
            </DayButton>
            <span className="min-w-[7.5rem] text-center text-[13px] font-semibold">{longDay.format(new Date(`${day}T00:00:00Z`))}</span>
            <DayButton label="Next day" onClick={() => goTo(shiftDay(day, 1))}>
              <ChevronRight className="size-4" />
            </DayButton>
          </div>
          <button
            type="button"
            onClick={() => goTo(today)}
            disabled={day === today}
            className="h-9 rounded-lg border border-emerald-500/60 px-3 text-[13px] font-semibold text-emerald-700 transition hover:bg-emerald-500/10 disabled:opacity-50 dark:text-emerald-300"
          >
            Today
          </button>
          <p className="text-[13px] text-muted-foreground">
            {dayCounts.watching} watching · <span className="text-emerald-600 dark:text-emerald-400">{dayCounts.played} played out</span> ·{' '}
            <span className="text-red-600 dark:text-red-400">{dayCounts.didnt} didn't</span>
          </p>
          {canEdit && (
            <button
              type="button"
              onClick={() => setForm({ open: true, data: null })}
              className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-400 px-4 text-[13px] font-bold text-emerald-950 transition hover:bg-emerald-300"
            >
              <Plus className="size-4" /> Add setup
            </button>
          )}
        </header>
        <p className="mt-1 text-[13px] text-muted-foreground">
          Staff-curated daily watchlist of small-cap setups: catalysts, liquidity and clean levels.
        </p>

        <div className="mt-5 grid gap-5 @7xl:grid-cols-[minmax(0,1fr)_17rem]">
          <section className="min-w-0 overflow-hidden rounded-xl border border-border/70">
            {dayEntries.length === 0 ? (
              <div className="flex flex-col items-center px-6 py-16 text-center">
                <span className="flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                  <Radar className="size-5" />
                </span>
                <p className="mt-4 text-base font-bold">No setups for {longDay.format(new Date(`${day}T00:00:00Z`))}</p>
                <p className="mt-1 text-[13px] text-muted-foreground">
                  {canEdit ? 'Add the first setup for this day.' : 'Staff post the watchlist before the open.'}
                </p>
                {latestDay && latestDay !== day && (
                  <button
                    type="button"
                    onClick={() => goTo(latestDay)}
                    className="mt-4 h-9 rounded-lg border border-border px-4 text-[13px] font-semibold transition hover:bg-accent"
                  >
                    Jump to latest ({longDay.format(new Date(`${latestDay}T00:00:00Z`))})
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Desktop table */}
                <div className="scrollbar-slim hidden overflow-x-auto @3xl:block">
                  <div className="min-w-[980px]">
                  <div className="grid grid-cols-[1.25rem_7rem_6.5rem_6.5rem_4.5rem_8rem_minmax(9rem,1fr)_minmax(10rem,1.1fr)_7.75rem_2rem] items-center gap-3 border-b border-border/70 px-3 py-2.5 text-xs text-muted-foreground">
                    <span />
                    <span>Ticker (cap)</span>
                    <span>Setup</span>
                    <span>Price (now)</span>
                    <span>Volume</span>
                    <span>Key levels</span>
                    <span>Thesis</span>
                    <span>Latest news</span>
                    <span>Status</span>
                    <span>By</span>
                  </div>
                  {dayEntries.map((entry) => (
                    <ScannerRow
                      key={entry.id}
                      entry={entry}
                      quote={quotes[entry.ticker.toUpperCase()]}
                      cap={caps[entry.ticker.toUpperCase()] ?? null}
                      headline={headlines[entry.ticker.toUpperCase()]}
                      expanded={expanded === entry.id}
                      onToggle={() => setExpanded((id) => (id === entry.id ? null : entry.id))}
                      canEdit={canEdit}
                      onStatus={(s) => setStatus(entry, s)}
                      onEdit={() => editEntry(entry)}
                      onDelete={() => setConfirmDelete(entry)}
                    />
                  ))}
                  </div>
                </div>
                {/* Phone cards */}
                <div className="divide-y divide-border/60 @3xl:hidden">
                  {dayEntries.map((entry) => (
                    <ScannerCard
                      key={entry.id}
                      entry={entry}
                      quote={quotes[entry.ticker.toUpperCase()]}
                      cap={caps[entry.ticker.toUpperCase()] ?? null}
                      headline={headlines[entry.ticker.toUpperCase()]}
                      expanded={expanded === entry.id}
                      onToggle={() => setExpanded((id) => (id === entry.id ? null : entry.id))}
                      canEdit={canEdit}
                      onStatus={(s) => setStatus(entry, s)}
                      onEdit={() => editEntry(entry)}
                    />
                  ))}
                </div>
              </>
            )}
          </section>

          <aside className="grid content-start gap-4 sm:grid-cols-2 @7xl:grid-cols-1">
            <MonthCalendar day={day} today={today} marked={datesWithEntries} onPick={goTo} />
            <WeekCard entries={entries} day={day} />
          </aside>
        </div>
      </div>

      <ScannerEntryForm
        open={form.open}
        onOpenChange={(open) => setForm((s) => ({ ...s, open }))}
        initialData={form.data}
        defaultDate={form.data ? undefined : new Date(`${day}T12:00:00Z`)}
      />

      <AlertDialog open={Boolean(confirmDelete)} onOpenChange={(open) => !open && setConfirmDelete(null)}>
        <AlertDialogContent className="border-border bg-card text-card-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete the {confirmDelete?.ticker} setup?</AlertDialogTitle>
            <AlertDialogDescription>This removes it from the scanner for everyone. It cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-border bg-card text-card-foreground hover:bg-accent">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 text-white hover:bg-red-500"
              onClick={() => {
                if (confirmDelete) mutate.submit({ intent: 'delete', id: confirmDelete.id }, { method: 'post', action: '/resources/scanner' });
                setConfirmDelete(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

type RowProps = {
  entry: Entry;
  quote: Quote | undefined;
  cap: number | null;
  headline: Headline | undefined;
  expanded: boolean;
  onToggle: () => void;
  canEdit: boolean;
  onStatus: (status: Status) => void;
  onEdit: () => void;
  onDelete?: () => void;
};

function ScannerRow({ entry, quote, cap, headline, expanded, onToggle, canEdit, onStatus, onEdit, onDelete }: RowProps) {
  const levels = parseLevels(entry.priceLevels);
  return (
    <div className={cn('group border-b border-border/50 last:border-0', expanded && 'bg-accent/20')}>
      <div
        onClick={onToggle}
        className="grid cursor-pointer grid-cols-[1.25rem_7rem_6.5rem_6.5rem_4.5rem_8rem_minmax(9rem,1fr)_minmax(10rem,1.1fr)_7.75rem_2rem] items-center gap-3 px-3 py-3 text-[13px] hover:bg-accent/30"
      >
        <span className="text-muted-foreground">{expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}</span>
        <span onClick={(e) => e.stopPropagation()}>
          <Link to={`/news?q=${entry.ticker}&cap=all`} title={`${entry.ticker} news`}>
            <TickerChip ticker={entry.ticker} marketCap={cap} />
          </Link>
        </span>
        <span>{entry.setupType ? <SetupPill setup={entry.setupType} /> : <span className="text-muted-foreground">—</span>}</span>
        <PriceCell quote={quote} />
        <span className="font-mono text-xs">{formatVolume(quote?.volume)}</span>
        <span className="font-mono text-[11px] leading-snug">
          {levels ? (
            <LevelLines levels={levels} />
          ) : (
            <span className="line-clamp-3 font-sans text-muted-foreground">{entry.priceLevels ?? '—'}</span>
          )}
        </span>
        <span className="line-clamp-2 text-muted-foreground">{entry.description}</span>
        <HeadlineCell headline={headline} />
        <span onClick={(e) => e.stopPropagation()}>
          <StatusControl status={entry.status} canEdit={canEdit} onChange={onStatus} />
        </span>
        <Author user={entry.createdBy} />
      </div>
      {expanded && (
        <div className="grid gap-4 px-10 pb-4 pt-1 @5xl:grid-cols-[1fr_1.1fr_1fr]">
          <div>
            <p className="mb-1 text-xs font-bold">Full thesis</p>
            <p className="whitespace-pre-line text-[13px] leading-relaxed text-muted-foreground">{entry.description}</p>
            {entry.volume && <p className="mt-2 text-xs text-muted-foreground">Planned volume: <span className="font-mono text-card-foreground">{entry.volume}</span></p>}
          </div>
          <div>
            <p className="mb-1 text-xs font-bold">Levels ({entry.ticker})</p>
            {levels ? <LevelLadder levels={levels} price={quote?.price ?? null} changePct={quote?.changePct ?? null} /> : (
              <p className="text-[13px] text-muted-foreground">{entry.priceLevels ?? 'No levels given.'}</p>
            )}
          </div>
          <div className="space-y-2">
            <NoteCard icon={<Trophy className="size-3.5 text-amber-500" />} title="Outcome notes" text={entry.outcomeNotes ?? (entry.status === 'WATCHING' ? '— (Watching)' : '—')} />
            <NoteCard icon={<BarChart3 className="size-3.5 text-sky-500" />} title="Execution gap" text={entry.executionGapNotes ?? 'N/A'} />
            {canEdit && (
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={onEdit} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold transition hover:bg-accent">
                  <Pencil className="size-3.5" /> Edit
                </button>
                {onDelete && (
                  <button type="button" onClick={onDelete} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold text-muted-foreground transition hover:text-red-500">
                    <Trash2 className="size-3.5" /> Delete
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ScannerCard({ entry, quote, cap, headline, expanded, onToggle, canEdit, onStatus, onEdit }: RowProps) {
  const levels = parseLevels(entry.priceLevels);
  return (
    <div className="p-4" onClick={onToggle}>
      <div className="flex flex-wrap items-center gap-2">
        <TickerChip ticker={entry.ticker} marketCap={cap} />
        {entry.setupType && <SetupPill setup={entry.setupType} />}
        <span className="ml-auto" onClick={(e) => e.stopPropagation()}>
          <StatusControl status={entry.status} canEdit={canEdit} onChange={onStatus} />
        </span>
      </div>
      <div className="mt-2">
        <PriceCell quote={quote} large />
      </div>
      <p className={cn('mt-1 text-[13px] text-muted-foreground', !expanded && 'line-clamp-2')}>{entry.description}</p>
      {headline && (
        <div className="mt-2">
          <HeadlineCell headline={headline} />
        </div>
      )}
      {expanded && (
        <div className="mt-3 space-y-2 text-[13px]">
          {levels ? <LevelLadder levels={levels} price={quote?.price ?? null} changePct={quote?.changePct ?? null} /> : entry.priceLevels && <p className="text-muted-foreground">{entry.priceLevels}</p>}
          {entry.outcomeNotes && <NoteCard icon={<Trophy className="size-3.5 text-amber-500" />} title="Outcome notes" text={entry.outcomeNotes} />}
          {entry.executionGapNotes && <NoteCard icon={<BarChart3 className="size-3.5 text-sky-500" />} title="Execution gap" text={entry.executionGapNotes} />}
          {canEdit && (
            <button type="button" onClick={(e) => { e.stopPropagation(); onEdit(); }} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold">
              <Pencil className="size-3.5" /> Edit
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function PriceCell({ quote, large }: { quote: Quote | undefined; large?: boolean }) {
  const change = quote?.changePct;
  return (
    <span className={cn('font-mono', large ? 'text-lg font-bold' : 'text-[13px]')}>
      {formatPrice(quote?.price)}{' '}
      {change != null && (
        <span className={cn('font-bold', change >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400')}>
          {pctText(change)}
        </span>
      )}
    </span>
  );
}

function LevelLines({ levels }: { levels: Levels }) {
  return (
    <span className="block">
      {levels.entry != null && <span className="block">Entry {levels.entryDirection ?? ''} {levels.entry}</span>}
      {levels.target != null && <span className="block">Target {levels.target}</span>}
      {levels.stop != null && <span className="block">Stop {levels.stop}</span>}
    </span>
  );
}

/**
 * Stop · Entry · Target on one axis, with today's price marked. The question
 * it answers at a glance: is the setup still in play, triggered, or blown?
 */
function LevelLadder({ levels, price, changePct }: { levels: Levels; price: number | null; changePct: number | null }) {
  const points = [
    levels.stop != null ? { label: 'Stop', value: levels.stop, cls: 'bg-red-500', text: 'text-red-500' } : null,
    levels.entry != null ? { label: 'Entry', value: levels.entry, cls: 'bg-card-foreground', text: '' } : null,
    levels.target != null ? { label: 'Target', value: levels.target, cls: 'bg-emerald-500', text: 'text-emerald-500' } : null,
  ].filter((p): p is NonNullable<typeof p> => p !== null);
  const values = [...points.map((p) => p.value), ...(price != null ? [price] : [])];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const at = (v: number) => `${4 + ((v - min) / span) * 92}%`;

  return (
    <div className="pb-1">
      <div className="relative mx-1 mt-8 h-10">
        <div className="absolute left-0 right-0 top-1.5 h-[3px] rounded-full bg-gradient-to-r from-red-500/60 via-muted-foreground/40 to-emerald-500/60" />
        {points.map((p) => (
          <div key={p.label} className="absolute top-0 -translate-x-1/2 text-center" style={{ left: at(p.value) }}>
            <span className={cn('mx-auto block size-3 rounded-full ring-2 ring-card', p.cls)} />
            <span className={cn('mt-1 block font-mono text-[11px] font-bold', p.text)}>{p.value}</span>
            <span className="block text-[10px] text-muted-foreground">{p.label}</span>
          </div>
        ))}
        {price != null && (
          <div className="absolute -top-7 -translate-x-1/2" style={{ left: at(price) }}>
            <span className="block whitespace-nowrap rounded-md border border-emerald-500/60 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
              {formatPrice(price)} {pctText(changePct)}
            </span>
          </div>
        )}
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">{formatLevels(levels)}</p>
    </div>
  );
}

function HeadlineCell({ headline }: { headline: Headline | undefined }) {
  if (!headline) return <span className="text-muted-foreground">—</span>;
  return (
    <a
      href={headline.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="block min-w-0"
      title={headline.headline}
    >
      <span className="line-clamp-2 text-[12px] font-medium leading-snug text-sky-600 hover:underline dark:text-sky-400">{headline.headline}</span>
      <CatalystBadge catalyst={headline.catalyst} className="mt-1 px-1.5 py-0 text-[10px]" />
    </a>
  );
}

function SetupPill({ setup }: { setup: string }) {
  return <span className={cn('inline-block truncate rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset', setupTone(setup))}>{setup}</span>;
}

function StatusControl({ status, canEdit, onChange }: { status: Status; canEdit: boolean; onChange: (s: Status) => void }) {
  const pill = (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold ring-1 ring-inset', STATUS[status].cls)}>
      {STATUS[status].label}
      {canEdit && <ChevronDown className="size-3" />}
    </span>
  );
  if (!canEdit) return pill;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label="Change status">{pill}</button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {(Object.keys(STATUS) as Status[]).map((s) => (
          <DropdownMenuItem key={s} onSelect={() => s !== status && onChange(s)}>
            <span className={cn('size-2 rounded-full', STATUS[s].dot)} /> {STATUS[s].label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Author({ user }: { user: Entry['createdBy'] }) {
  const name = user.name ?? user.username ?? '?';
  return (
    <Avatar className="size-8" title={name}>
      {user.image && <AvatarImage src={getUserImagePath(user.image.id)} alt={name} />}
      <AvatarFallback className="text-xs">{name.slice(0, 2).toUpperCase()}</AvatarFallback>
    </Avatar>
  );
}

function NoteCard({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <div className="rounded-lg border border-border/70 px-3 py-2">
      <p className="mb-0.5 flex items-center gap-1.5 text-xs font-bold">
        {icon}
        {title}
      </p>
      <p className="whitespace-pre-line text-[13px] text-muted-foreground">{text}</p>
    </div>
  );
}

function DayButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className="rounded-md p-1.5 text-muted-foreground transition hover:bg-accent hover:text-card-foreground">
      {children}
    </button>
  );
}

function MonthCalendar({ day, today, marked, onPick }: { day: string; today: string; marked: Set<string>; onPick: (day: string) => void }) {
  const [month, setMonth] = React.useState(day.slice(0, 7));
  React.useEffect(() => setMonth(day.slice(0, 7)), [day]);
  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // Monday-first
  const cells: (string | null)[] = [...Array.from({ length: lead }, () => null), ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const shift = (delta: number) => setMonth(new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7));

  return (
    <div className="rounded-xl border border-border/70 p-3">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-[15px] font-bold">{monthTitle.format(first)}</p>
        <span className="flex">
          <DayButton label="Previous month" onClick={() => shift(-1)}>
            <ChevronLeft className="size-4" />
          </DayButton>
          <DayButton label="Next month" onClick={() => shift(1)}>
            <ChevronRight className="size-4" />
          </DayButton>
        </span>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center text-[11px]">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
          <span key={d} className="pb-1 text-muted-foreground">{d}</span>
        ))}
        {cells.map((key, i) =>
          key ? (
            <button
              key={key}
              type="button"
              onClick={() => onPick(key)}
              className={cn(
                'relative flex h-8 items-center justify-center rounded-md text-[13px] transition hover:bg-accent',
                key === day && 'bg-emerald-400 font-bold text-emerald-950 hover:bg-emerald-300',
                key === today && key !== day && 'ring-1 ring-inset ring-emerald-500/60'
              )}
            >
              {Number(key.slice(8))}
              {marked.has(key) && <span className={cn('absolute bottom-1 size-1 rounded-full', key === day ? 'bg-emerald-950' : 'bg-emerald-500')} />}
            </button>
          ) : (
            <span key={i} />
          )
        )}
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <span className="size-1.5 rounded-full bg-emerald-500" /> day with setups
      </p>
    </div>
  );
}

/** Hit rate for the selected day's week: played out ÷ (played out + didn't). */
function WeekCard({ entries, day }: { entries: Entry[]; day: string }) {
  const d = new Date(`${day}T00:00:00Z`);
  const monday = shiftDay(day, -((d.getUTCDay() + 6) % 7));
  const sunday = shiftDay(monday, 6);
  const week = entries.filter((e) => {
    const k = dayKeyOf(e.targetDate);
    return k >= monday && k <= sunday;
  });
  const played = week.filter((e) => e.status === 'PLAYED_OUT').length;
  const didnt = week.filter((e) => e.status === 'DIDNT_PLAY_OUT').length;
  const watching = week.filter((e) => e.status === 'WATCHING').length;
  const decided = played + didnt;
  const share = (n: number) => (week.length ? ` (${Math.round((n / week.length) * 100)}%)` : '');
  const range = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

  return (
    <div className="rounded-xl border border-border/70 p-3">
      <div className="flex items-baseline justify-between">
        <p className="text-[15px] font-bold">This week</p>
        <p className="text-[11px] text-muted-foreground">
          {range.format(new Date(`${monday}T00:00:00Z`))} – {range.format(new Date(`${sunday}T00:00:00Z`))}
        </p>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Hit rate</p>
      <p className="font-mono text-4xl font-extrabold text-emerald-500 dark:text-emerald-400">
        {decided ? `${Math.round((played / decided) * 100)}%` : '—'}
      </p>
      <ul className="mt-3 space-y-1.5 text-[13px]">
        <WeekLine dot={STATUS.PLAYED_OUT.dot} label="Played out" value={`${played}${share(played)}`} />
        <WeekLine dot={STATUS.WATCHING.dot} label="Watching" value={`${watching}${share(watching)}`} />
        <WeekLine dot={STATUS.DIDNT_PLAY_OUT.dot} label="Didn't play out" value={`${didnt}${share(didnt)}`} />
      </ul>
    </div>
  );
}

function WeekLine({ dot, label, value }: { dot: string; label: string; value: string }) {
  return (
    <li className="flex items-center gap-2">
      <span className={cn('size-2 rounded-full', dot)} />
      {label}
      <span className="ml-auto font-mono text-muted-foreground">{value}</span>
    </li>
  );
}
