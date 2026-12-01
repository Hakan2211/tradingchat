import { cn } from '#/lib/utils';
import { formatMarketCap, MICRO_CAP_MAX, SMALL_CAP_MAX } from '#/utils/news/constants';

/**
 * Badges for the news feed. Colour carries meaning here, so the mapping is
 * deliberate rather than decorative:
 *
 *   - Dilution (OFFERING / SHELF / REVERSE_SPLIT) is red-orange. On a
 *     low-float name it is the trade, and it is bad news for holders.
 *   - Halts are deep red, resumptions green — matching how a trader reads them.
 *   - Everything unclassified is muted, so it recedes.
 *
 * Every colour is an explicit pair, never `primary`: this app's dark theme
 * makes `--primary` a translucent navy that disappears on the dark card.
 */

/** Solid pills, light-on-dark in both themes: the catalyst is a label, not text. */
const CATALYST_STYLES: Record<string, { badge: string; dot: string }> = {
  OFFERING: { badge: 'bg-red-600 text-white', dot: 'bg-red-500' },
  SHELF: { badge: 'bg-orange-600 text-white', dot: 'bg-orange-500' },
  REVERSE_SPLIT: { badge: 'bg-slate-600 text-white', dot: 'bg-slate-400' },
  HALT: { badge: 'bg-red-900 text-red-50 ring-1 ring-inset ring-red-500/50', dot: 'bg-red-700' },
  RESUMPTION: { badge: 'bg-emerald-600 text-white', dot: 'bg-emerald-500' },
  FDA: { badge: 'bg-violet-700 text-white', dot: 'bg-violet-500' },
  MERGER: { badge: 'bg-blue-700 text-white', dot: 'bg-blue-500' },
  CONTRACT: { badge: 'bg-sky-700 text-white', dot: 'bg-sky-500' },
  EARNINGS: { badge: 'bg-amber-600 text-white', dot: 'bg-amber-500' },
  INSIDER: { badge: 'bg-teal-700 text-white', dot: 'bg-teal-500' },
  UPLISTING: { badge: 'bg-emerald-700 text-white', dot: 'bg-emerald-500' },
  OTHER: { badge: 'bg-muted text-muted-foreground', dot: 'bg-muted-foreground/50' },
};

export const CATALYST_LABELS: Record<string, string> = {
  OFFERING: 'Offering',
  SHELF: 'Shelf',
  REVERSE_SPLIT: 'Split',
  HALT: 'Halt',
  RESUMPTION: 'Resumed',
  FDA: 'FDA',
  MERGER: 'M&A',
  CONTRACT: 'Contract',
  EARNINGS: 'Earnings',
  INSIDER: 'Insider',
  UPLISTING: 'Uplisting',
  OTHER: 'Other',
};

export function catalystDotClass(catalyst: string): string {
  return (CATALYST_STYLES[catalyst] ?? CATALYST_STYLES.OTHER).dot;
}

export function CatalystBadge({
  catalyst,
  className,
}: {
  catalyst: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-md px-2 py-0.5 text-[11px] font-semibold',
        (CATALYST_STYLES[catalyst] ?? CATALYST_STYLES.OTHER).badge,
        className
      )}
    >
      {CATALYST_LABELS[catalyst] ?? catalyst}
    </span>
  );
}

/** Below this, a chip turns amber: the sub-$100M names are where it gets wild. */
const NANO_CAP_MAX = 100_000_000;

function chipTone(marketCap: number | null | undefined): string {
  if (marketCap != null && marketCap >= SMALL_CAP_MAX)
    return 'bg-slate-500/20 text-slate-800 ring-slate-500/30 dark:text-slate-200';
  if (marketCap != null && marketCap < NANO_CAP_MAX)
    return 'bg-amber-500/20 text-amber-900 ring-amber-500/40 dark:bg-amber-600/25 dark:text-amber-200';
  return 'bg-sky-500/15 text-sky-900 ring-sky-500/35 dark:bg-sky-600/25 dark:text-sky-100';
}

/**
 * The ticker is the most scannable thing on a row. It is a button: pressing it
 * opens the ticker panel. The market cap rides inside the chip so size is read
 * in the same glance as the symbol -- "$12M" and "$40B" are different trades.
 */
export function TickerChip({
  ticker,
  marketCap,
  selected,
  onSelect,
}: {
  ticker: string;
  marketCap?: number | null;
  selected?: boolean;
  onSelect?: (ticker: string) => void;
}) {
  const cap = formatMarketCap(marketCap);
  const content = (
    <>
      <span className="font-mono text-[12px] font-bold tracking-tight">{ticker}</span>
      {cap && <span className="font-mono text-[11px] font-semibold tabular-nums opacity-90">{cap}</span>}
    </>
  );
  const className = cn(
    'inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 ring-1 ring-inset transition',
    chipTone(marketCap),
    selected && 'ring-2 ring-sky-400',
    onSelect && 'hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400'
  );
  if (!onSelect) return <span className={className}>{content}</span>;
  return (
    <button
      type="button"
      className={className}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(ticker);
      }}
      title={`Open ${ticker}`}
    >
      {content}
    </button>
  );
}

/** "Micro cap $112M" -- the tier word for the ticker panel header. */
export function CapTierBadge({ marketCap }: { marketCap: number | null }) {
  const tier =
    marketCap == null
      ? { label: 'Cap unknown', cls: 'bg-muted text-muted-foreground' }
      : marketCap < MICRO_CAP_MAX
      ? { label: 'Micro cap', cls: 'bg-amber-500/20 text-amber-800 ring-1 ring-inset ring-amber-500/40 dark:text-amber-200' }
      : marketCap < SMALL_CAP_MAX
      ? { label: 'Small cap', cls: 'bg-sky-500/15 text-sky-800 ring-1 ring-inset ring-sky-500/35 dark:text-sky-200' }
      : { label: 'Large cap', cls: 'bg-slate-500/20 text-slate-800 ring-1 ring-inset ring-slate-500/30 dark:text-slate-200' };
  return (
    <span className={cn('shrink-0 rounded-lg px-2.5 py-1 text-[12px] font-bold', tier.cls)}>
      {tier.label}
      {marketCap != null && <span className="ml-1.5 font-mono">{formatMarketCap(marketCap)}</span>}
    </span>
  );
}

/**
 * The source label exists mainly to mark PROMOTIONAL wires. A paid-placement
 * release presented with the same weight as an 8-K teaches people to get run
 * over, so the tier is always visible on those.
 */
export function SourceBadge({
  feedName,
  tier,
  className,
}: {
  feedName: string;
  tier: string | null;
  className?: string;
}) {
  const promotional = tier === 'PROMOTIONAL';
  return (
    <span
      className={cn(
        'inline-flex min-w-0 items-center gap-1 truncate text-[12px]',
        promotional
          ? 'font-medium text-yellow-700 dark:text-yellow-400'
          : 'text-muted-foreground',
        className
      )}
      title={promotional ? 'Paid-placement wire — treat with caution' : feedName}
    >
      {promotional ? '⚠ ' : ''}
      {shortSourceName(feedName)}
    </span>
  );
}

/** "PR Newswire (Financial Services)" -> "PR Newswire": the column is narrow. */
export function shortSourceName(name: string): string {
  return name.replace(/\s*\(.*\)\s*$/, '').replace(/^Nasdaq Trade Halts$/, 'Nasdaq');
}

/**
 * Priority score: five segments plus the number. The eye reads "how full"
 * down a column faster than it reads digits; the number is there for the
 * moment you want to compare two.
 */
export function ScorePill({ score, threshold }: { score: number; threshold: number }) {
  const hot = score >= threshold;
  const filled = Math.max(0, Math.min(5, Math.ceil(score / 20)));
  return (
    <span
      className="inline-flex shrink-0 items-center gap-2"
      title={`Priority score ${score} of 100${hot ? ' — at or above the alert threshold' : ''}`}
    >
      <span className="flex items-center gap-[2px]" aria-hidden>
        {[0, 1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={cn(
              'h-2.5 w-[5px] rounded-[1.5px]',
              i < filled ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-muted-foreground/20'
            )}
          />
        ))}
      </span>
      <span
        className={cn(
          'w-6 font-mono text-[13px] tabular-nums',
          hot ? 'font-bold text-card-foreground' : 'text-muted-foreground'
        )}
      >
        {score}
      </span>
    </span>
  );
}
