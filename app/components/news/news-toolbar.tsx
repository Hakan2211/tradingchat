import * as React from 'react';
import { Check, ChevronDown, Filter, ListFilter, RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import { cn } from '#/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '#/components/ui/popover';
import { NEWS_CATALYSTS, type CapSegment } from '#/utils/news/constants';
import { activeFilterCount, type FeedFilters } from '#/utils/news/feed-filters';
import { CATALYST_LABELS, catalystDotClass } from './news-badges';

type Source = { key: string; name: string; tier: string | null; kind: string };

/**
 * The filter bar.
 *
 * The old bar put all twelve catalysts and every source on screen as chips,
 * permanently -- two rows of controls before the first headline. Here the
 * decisions a trader makes many times a day (which market-cap segment, which
 * ticker, hot only) stay one click away, and the rarer ones fold into
 * popovers that say how many are set.
 */
export function NewsToolbar({
  filters,
  sources,
  alertThreshold,
  searchRef,
  onCap,
  onQuery,
  onToggle,
  onSetMany,
  onMinScore,
  onAnyTicker,
  onReset,
}: {
  filters: FeedFilters;
  sources: Source[];
  alertThreshold: number;
  searchRef: React.RefObject<HTMLInputElement | null>;
  onCap: (cap: CapSegment) => void;
  onQuery: (value: string) => void;
  onToggle: (key: 'catalyst' | 'source', value: string) => void;
  onSetMany: (key: 'catalyst' | 'source', values: string[]) => void;
  onMinScore: (score: number) => void;
  onAnyTicker: (showAll: boolean) => void;
  onReset: () => void;
}) {
  const hotOnly = filters.minScore >= alertThreshold;
  const active = activeFilterCount(filters);
  // Phones get the cap tabs plus one filter button; the rest folds below it.
  const [mobileOpen, setMobileOpen] = React.useState(false);

  const controls = (
    <>
      <label className="relative flex min-w-[11rem] flex-1 items-center md:max-w-xs">
        <Search className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
        <input
          ref={searchRef}
          type="search"
          placeholder="Search ticker or keyword…"
          aria-label="Search ticker or keyword"
          defaultValue={filters.query}
          onChange={(event) => onQuery(event.target.value.trim())}
          className="h-9 w-full rounded-lg border border-border bg-muted/40 pl-9 pr-9 text-[13px] placeholder:text-muted-foreground focus:border-sky-500 focus:bg-transparent focus:outline-none focus:ring-2 focus:ring-sky-500/30"
        />
        <kbd className="pointer-events-none absolute right-2.5 hidden rounded border border-border px-1.5 font-mono text-[11px] text-muted-foreground md:block">
          /
        </kbd>
      </label>

      <button
        type="button"
        role="switch"
        aria-checked={hotOnly}
        onClick={() => onMinScore(hotOnly ? 0 : alertThreshold)}
        className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg px-1 text-[13px] font-medium"
        title={`Only stories scoring ${alertThreshold}+ (the alert threshold)`}
      >
        {/*
          Track 36px with 2px padding = 32px inside; the 16px knob travels
          exactly 16px (translate-x-4). shrink-0 is load-bearing: without it the
          toolbar squeezed the track narrower than the knob's travel and the
          knob slid out over the flame.
        */}
        <span
          className={cn(
            'inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors',
            hotOnly ? 'bg-emerald-500' : 'bg-muted-foreground/30'
          )}
        >
          <span
            className={cn(
              'size-4 rounded-full bg-white shadow-sm transition-transform duration-200',
              hotOnly ? 'translate-x-4' : 'translate-x-0'
            )}
          />
        </span>
        <span aria-hidden>🔥</span>
        Hot only
      </button>

      <div className="flex items-center gap-2 md:ml-auto">
        <CatalystPopover selected={filters.catalysts} onToggle={onToggle} onSetMany={onSetMany} />
        <MorePopover
          filters={filters}
          sources={sources}
          alertThreshold={alertThreshold}
          onToggle={onToggle}
          onMinScore={onMinScore}
          onAnyTicker={onAnyTicker}
        />
        {active > 0 && (
          <button
            type="button"
            onClick={onReset}
            title="Reset filters"
            className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-[13px] text-muted-foreground transition hover:text-card-foreground"
          >
            <RotateCcw className="size-3.5" />
            <span className="hidden lg:inline">Reset</span>
          </button>
        )}
      </div>
    </>
  );

  return (
    <div className="border-b border-border/70 px-4 pb-3 pt-1 md:px-6">
      <div className="flex items-start gap-3">
        <CapSegmentControl value={filters.cap} onChange={onCap} />
        <div className="hidden min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2 md:flex">{controls}</div>
        <button
          type="button"
          onClick={() => setMobileOpen((open) => !open)}
          aria-expanded={mobileOpen}
          aria-label="Filters"
          className={cn(
            'relative ml-auto inline-flex size-9 items-center justify-center rounded-lg border md:hidden',
            mobileOpen || active > 0
              ? 'border-sky-500/60 text-sky-700 dark:text-sky-300'
              : 'border-border text-muted-foreground'
          )}
        >
          <ListFilter className="size-4" />
          {active > 0 && (
            <span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-sky-500 text-[10px] font-bold text-white">
              {active}
            </span>
          )}
        </button>
      </div>
      {mobileOpen && <div className="mt-3 flex flex-wrap items-center gap-2 md:hidden">{controls}</div>}
    </div>
  );
}

const CAP_OPTIONS: { value: CapSegment; label: string; hint: string }[] = [
  { value: 'small', label: 'Small caps', hint: 'Under $2B market cap, or no cap on file (OTC, new listings)' },
  { value: 'large', label: 'Large caps', hint: '$2B market cap and up' },
  { value: 'all', label: 'All', hint: 'Every story, including ones with no ticker' },
];

function CapSegmentControl({
  value,
  onChange,
}: {
  value: CapSegment;
  onChange: (cap: CapSegment) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Market cap"
      className="inline-flex h-9 shrink-0 items-center rounded-lg bg-muted p-1"
    >
      {CAP_OPTIONS.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            title={option.hint}
            onClick={() => onChange(option.value)}
            className={cn(
              'h-7 rounded-md px-3 text-[13px] font-semibold transition',
              active
                ? 'bg-sky-100 text-sky-950 shadow-sm dark:bg-sky-100 dark:text-slate-900'
                : 'text-muted-foreground hover:text-card-foreground'
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** One-click groups of catalysts, for the questions traders actually ask. */
const CATALYST_PRESETS: { label: string; values: string[] }[] = [
  { label: 'Dilution', values: ['OFFERING', 'SHELF', 'REVERSE_SPLIT'] },
  { label: 'Halts', values: ['HALT', 'RESUMPTION'] },
  { label: 'Biotech', values: ['FDA'] },
  { label: 'Deals', values: ['MERGER', 'CONTRACT'] },
];

function TriggerButton({
  active,
  children,
  ...props
}: React.ComponentProps<'button'> & { active: boolean }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        'inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium transition',
        active
          ? 'border-sky-500/60 bg-sky-500/10 text-sky-800 dark:text-sky-200'
          : 'border-border text-muted-foreground hover:bg-accent hover:text-card-foreground'
      )}
    >
      {children}
      <ChevronDown className="size-3.5 opacity-60" />
    </button>
  );
}

function CatalystPopover({
  selected,
  onToggle,
  onSetMany,
}: {
  selected: string[];
  onToggle: (key: 'catalyst', value: string) => void;
  onSetMany: (key: 'catalyst', values: string[]) => void;
}) {
  const set = new Set(selected);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <TriggerButton active={selected.length > 0}>
          <Filter className="size-3.5" />
          Catalyst
          {selected.length > 0 && (
            <span className="rounded bg-sky-500 px-1 text-[10px] font-bold text-white tabular-nums">
              {selected.length}
            </span>
          )}
        </TriggerButton>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-2">
        <div className="mb-2 flex flex-wrap gap-1">
          {CATALYST_PRESETS.map((preset) => {
            const on =
              preset.values.length === selected.length &&
              preset.values.every((value) => set.has(value));
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => onSetMany('catalyst', on ? [] : preset.values)}
                className={cn(
                  'rounded-full border px-2.5 py-0.5 text-xs font-medium transition',
                  on
                    ? 'border-sky-500 bg-sky-500 text-white'
                    : 'border-border text-muted-foreground hover:bg-accent hover:text-popover-foreground'
                )}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-2 gap-0.5">
          {NEWS_CATALYSTS.map((catalyst) => (
            <CheckRow
              key={catalyst}
              checked={set.has(catalyst)}
              onClick={() => onToggle('catalyst', catalyst)}
            >
              <span className={cn('size-2 shrink-0 rounded-full', catalystDotClass(catalyst))} />
              {CATALYST_LABELS[catalyst] ?? catalyst}
            </CheckRow>
          ))}
        </div>
        {selected.length > 0 && (
          <button
            type="button"
            onClick={() => onSetMany('catalyst', [])}
            className="mt-2 w-full rounded-md py-1 text-xs text-muted-foreground hover:bg-accent"
          >
            Clear catalysts
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}

const SCORE_STEPS = [0, 40, 60, 80];

function MorePopover({
  filters,
  sources,
  alertThreshold,
  onToggle,
  onMinScore,
  onAnyTicker,
}: {
  filters: FeedFilters;
  sources: Source[];
  alertThreshold: number;
  onToggle: (key: 'source', value: string) => void;
  onMinScore: (score: number) => void;
  onAnyTicker: (showAll: boolean) => void;
}) {
  const count =
    filters.sources.length +
    (filters.minScore && filters.minScore !== alertThreshold ? 1 : 0) +
    (filters.withTickerOnly ? 0 : 1);
  const selectedSources = new Set(filters.sources);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <TriggerButton active={count > 0}>
          <SlidersHorizontal className="size-3.5" />
          More
          {count > 0 && (
            <span className="rounded bg-sky-500 px-1 text-[10px] font-bold text-white tabular-nums">
              {count}
            </span>
          )}
        </TriggerButton>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-3">
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Minimum score
        </p>
        <div className="mb-3 grid grid-cols-4 gap-1 rounded-lg bg-muted p-0.5">
          {SCORE_STEPS.map((step) => (
            <button
              key={step}
              type="button"
              onClick={() => onMinScore(step)}
              className={cn(
                'h-7 rounded-md text-xs font-medium tabular-nums transition',
                filters.minScore === step
                  ? 'bg-popover text-popover-foreground shadow-sm ring-1 ring-border'
                  : 'text-muted-foreground hover:text-popover-foreground'
              )}
            >
              {step === 0 ? 'Any' : `${step}+`}
            </button>
          ))}
        </div>

        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Sources
        </p>
        <div className="scrollbar-slim mb-3 max-h-56 space-y-0.5 overflow-y-auto">
          {sources.map((source) => (
            <CheckRow
              key={source.key}
              checked={selectedSources.has(source.key)}
              onClick={() => onToggle('source', source.key)}
            >
              <span className="truncate">{source.name}</span>
              {source.tier === 'PROMOTIONAL' && (
                <span className="ml-auto text-[10px] text-yellow-700 dark:text-yellow-400">promo</span>
              )}
            </CheckRow>
          ))}
        </div>

        <CheckRow checked={!filters.withTickerOnly} onClick={() => onAnyTicker(filters.withTickerOnly)}>
          Include stories with no ticker
        </CheckRow>
        <p className="mt-1 pl-6 text-[11px] leading-snug text-muted-foreground">
          Off by default: you cannot trade what has no symbol, and most of it is private-company PR.
        </p>
      </PopoverContent>
    </Popover>
  );
}

function CheckRow({
  checked,
  onClick,
  children,
}: {
  checked: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[13px] transition hover:bg-accent"
    >
      <span
        className={cn(
          'flex size-4 shrink-0 items-center justify-center rounded border',
          checked ? 'border-sky-500 bg-sky-500 text-white' : 'border-border'
        )}
      >
        {checked && <Check className="size-3" strokeWidth={3} />}
      </span>
      {children}
    </button>
  );
}
