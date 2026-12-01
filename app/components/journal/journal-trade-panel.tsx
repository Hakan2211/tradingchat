import * as React from 'react';
import { useFetcher } from 'react-router';
import {
  ChevronLeft,
  ChevronRight,
  Heart,
  ImagePlus,
  Lightbulb,
  Loader2,
  Pencil,
  Plus,
  Tags,
  Target,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { cn } from '#/lib/utils';
import { TickerChip } from '#/components/news/news-badges';
import {
  computePnl,
  DEFAULT_MISTAKES,
  DEFAULT_SETUPS,
  EMOTIONAL_STATES,
  money,
  outcomeFromPnl,
  pct,
  tradePnl,
  tradePnlPct,
} from '#/utils/journal/stats';
import type { JournalSaveResult, JournalTradeDetail, SymbolSuggestion } from '#/utils/journal/types';
import { formatMarketCap } from '#/utils/news/constants';
import { OutcomePill, SidePill } from './journal-trades-table';

const ACTION = '/resources/journal-trade';

const dateTimeFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/* ========================================================= Detail view */

export function TradeDetailPanel({
  tradeId,
  position,
  total,
  onPrev,
  onNext,
  onEdit,
  onClose,
  onDeleted,
}: {
  tradeId: string;
  position: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
  onEdit: (trade: JournalTradeDetail) => void;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const fetcher = useFetcher<JournalTradeDetail>();
  const remove = useFetcher<JournalSaveResult>();
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const load = fetcher.load;
  React.useEffect(() => {
    setConfirmDelete(false);
    load(`${ACTION}?id=${encodeURIComponent(tradeId)}`);
  }, [tradeId, load]);
  React.useEffect(() => {
    if (remove.data && remove.data.ok && remove.data.deleted) onDeleted();
  }, [remove.data, onDeleted]);

  const trade = fetcher.data?.id === tradeId ? fetcher.data : null;
  const pnl = trade ? tradePnl(trade) : null;
  const pnlPct = trade ? tradePnlPct(trade) : null;

  return (
    <PanelShell
      title="Trade detail"
      onClose={onClose}
      actions={
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <NavButton label="Previous trade" onClick={onPrev} disabled={position <= 1}>
            <ChevronLeft className="size-4" />
          </NavButton>
          <span className="font-mono tabular-nums">
            {position} of {total}
          </span>
          <NavButton label="Next trade" onClick={onNext} disabled={position >= total}>
            <ChevronRight className="size-4" />
          </NavButton>
        </span>
      }
    >
      {!trade ? (
        <div className="space-y-3 p-5">
          {[60, 220, 120, 120].map((h, i) => (
            <div key={i} className="animate-pulse rounded-xl bg-muted/60" style={{ height: h }} />
          ))}
        </div>
      ) : (
        <div className="space-y-5 p-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <TickerChip ticker={trade.ticker} marketCap={trade.marketCap} />
              <SidePill direction={trade.direction} />
              <OutcomePill outcome={trade.outcome} />
              <span
                className={cn(
                  'font-mono text-base font-bold',
                  (pnl ?? 0) >= 0 ? 'text-emerald-500 dark:text-emerald-400' : 'text-red-500 dark:text-red-400'
                )}
              >
                {money(pnl, { sign: true })}
                {pnlPct != null && <span className="ml-1 text-sm">({pct(pnlPct)})</span>}
              </span>
              <button
                type="button"
                onClick={() => onEdit(trade)}
                className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-semibold transition hover:bg-accent"
              >
                <Pencil className="size-3.5" /> Edit
              </button>
            </div>
            <p className="mt-2 font-mono text-xs text-muted-foreground">
              {dateTimeFormat.format(new Date(trade.tradeDate))} ET
              {trade.positionSize != null && <> · Size: {trade.positionSize.toLocaleString('en-US')}</>}
              {trade.entryPrice != null && trade.exitPrice != null && (
                <>
                  {' '}
                  · ${trade.entryPrice} → ${trade.exitPrice}
                </>
              )}
            </p>
          </div>

          {trade.images.length > 0 && (
            <div className="space-y-2">
              {trade.images.map((image) => (
                <a
                  key={image.id}
                  href={`/resources/journal-images/${image.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block overflow-hidden rounded-xl border border-border/70"
                >
                  <img src={`/resources/journal-images/${image.id}`} alt={image.caption ?? `${trade.ticker} chart`} className="w-full" />
                </a>
              ))}
            </div>
          )}

          <DetailSection icon={<Target className="size-4" />} title="Thesis" text={trade.tradeThesis} />
          <DetailSection icon={<Zap className="size-4" />} title="Execution" text={trade.executionQuality} />
          <DetailSection icon={<Lightbulb className="size-4" />} title="Lessons" text={trade.lessonsLearned} />

          {trade.emotionalState && (
            <Row icon={<Heart className="size-4" />} title="Emotional state">
              <span className="rounded-md bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-500/40 dark:text-emerald-300">
                {trade.emotionalState}
              </span>
            </Row>
          )}

          {trade.setups.length + trade.mistakes.length + trade.otherTags.length > 0 && (
            <Row icon={<Tags className="size-4" />} title="Tags">
              <span className="flex flex-wrap gap-1.5">
                {trade.setups.map((t) => (
                  <Tag key={`s-${t}`} tone="setup">
                    {t}
                  </Tag>
                ))}
                {trade.otherTags.map((t) => (
                  <Tag key={`o-${t}`} tone="setup">
                    {t}
                  </Tag>
                ))}
                {trade.mistakes.map((t) => (
                  <Tag key={`m-${t}`} tone="mistake">
                    {t}
                  </Tag>
                ))}
              </span>
            </Row>
          )}

          <div className="border-t border-border/60 pt-4">
            {confirmDelete ? (
              <remove.Form method="post" action={ACTION} encType="multipart/form-data" className="flex items-center gap-2">
                <input type="hidden" name="_intent" value="delete" />
                <input type="hidden" name="id" value={trade.id} />
                <span className="text-xs text-muted-foreground">Delete this trade and its charts?</span>
                <button
                  type="submit"
                  disabled={remove.state !== 'idle'}
                  className="ml-auto h-8 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-60"
                >
                  {remove.state !== 'idle' ? 'Deleting…' : 'Delete'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="h-8 rounded-lg border border-border px-3 text-xs font-semibold"
                >
                  Keep
                </button>
              </remove.Form>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition hover:text-red-500"
              >
                <Trash2 className="size-3.5" /> Delete trade
              </button>
            )}
          </div>
        </div>
      )}
    </PanelShell>
  );
}

function DetailSection({ icon, title, text }: { icon: React.ReactNode; title: string; text: string | null }) {
  if (!text) return null;
  return (
    <Row icon={icon} title={title}>
      <p className="whitespace-pre-line text-[13px] leading-relaxed">{text}</p>
    </Row>
  );
}

function Row({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_1fr] gap-3">
      <p className="flex items-center gap-2 self-start text-[13px] font-bold">
        <span className="text-muted-foreground">{icon}</span>
        {title}
      </p>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function Tag({ tone, children }: { tone: 'setup' | 'mistake'; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        'rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
        tone === 'setup'
          ? 'bg-sky-500/15 text-sky-800 ring-sky-500/30 dark:text-sky-200'
          : 'bg-red-500/15 text-red-700 ring-red-500/40 dark:text-red-300'
      )}
    >
      {children}
    </span>
  );
}

/* ============================================================ The form */

/** `datetime-local` wants local wall-clock time without a zone. */
function toLocalInput(date: Date): string {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

export function TradeFormPanel({
  initial,
  knownSetups,
  knownMistakes,
  onClose,
  onSaved,
}: {
  /** Present = editing. */
  initial: JournalTradeDetail | null;
  knownSetups: string[];
  knownMistakes: string[];
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const save = useFetcher<JournalSaveResult>();
  const [ticker, setTicker] = React.useState(initial?.ticker ?? '');
  const [tickerCap, setTickerCap] = React.useState<number | null>(initial?.marketCap ?? null);
  const [direction, setDirection] = React.useState<'LONG' | 'SHORT'>(initial?.direction ?? 'LONG');
  const [entry, setEntry] = React.useState(initial?.entryPrice?.toString() ?? '');
  const [exit, setExit] = React.useState(initial?.exitPrice?.toString() ?? '');
  const [size, setSize] = React.useState(initial?.positionSize?.toString() ?? '');
  const [pnlOverride, setPnlOverride] = React.useState(
    initial && initial.pnl != null && initial.entryPrice == null ? initial.pnl.toString() : ''
  );
  const [when, setWhen] = React.useState(toLocalInput(initial ? new Date(initial.tradeDate) : new Date()));
  const [setups, setSetups] = React.useState<string[]>(initial?.setups ?? []);
  const [mistakes, setMistakes] = React.useState<string[]>(initial?.mistakes ?? []);
  const [emotion, setEmotion] = React.useState(initial?.emotionalState ?? '');
  const [files, setFiles] = React.useState<File[]>([]);
  const [removeImages, setRemoveImages] = React.useState<string[]>([]);
  const [more, setMore] = React.useState(Boolean(initial?.executionQuality || initial?.lessonsLearned));

  const num = (v: string) => {
    const n = Number(v.replace(/,/g, ''));
    return v.trim() === '' || !Number.isFinite(n) ? null : n;
  };
  const computed = computePnl(direction, num(entry), num(exit), num(size));
  const pnl = pnlOverride.trim() !== '' ? Number(pnlOverride) : computed;
  const pnlPctValue =
    num(entry) && num(exit) != null
      ? (((num(exit)! - num(entry)!) / num(entry)!) * 100) * (direction === 'LONG' ? 1 : -1)
      : null;
  const outcome = outcomeFromPnl(pnl);

  React.useEffect(() => {
    if (save.data?.ok) onSaved(save.data.id);
  }, [save.data, onSaved]);
  const errors = save.data && !save.data.ok ? save.data.errors : null;

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    form.set('_intent', initial ? 'update' : 'create');
    if (initial) form.set('id', initial.id);
    form.set('ticker', ticker);
    form.set('direction', direction);
    form.set('tradeDate', new Date(when).toISOString());
    // Controlled inputs without a `name`: set explicitly, commas stripped.
    form.set('entryPrice', entry.replace(/,/g, ''));
    form.set('exitPrice', exit.replace(/,/g, ''));
    form.set('positionSize', size.replace(/,/g, ''));
    form.set('setups', JSON.stringify(setups));
    form.set('mistakes', JSON.stringify(mistakes));
    form.set('emotionalState', emotion);
    form.set('pnl', pnlOverride);
    if (outcome) form.set('outcome', outcome);
    form.delete('chartImage');
    for (const file of files) form.append('chartImage', file);
    for (const id of removeImages) form.append('imagesToDelete', id);
    save.submit(form, { method: 'post', action: ACTION, encType: 'multipart/form-data' });
  };

  const allSetups = [...new Set([...DEFAULT_SETUPS, ...knownSetups, ...setups])];
  const allMistakes = [...new Set([...DEFAULT_MISTAKES, ...knownMistakes, ...mistakes])];

  return (
    <PanelShell
      title={initial ? `Edit ${initial.ticker} trade` : 'New trade'}
      icon={<Plus className="size-4" />}
      onClose={onClose}
    >
      <form onSubmit={submit} className="space-y-4 p-5">
        <div className="grid grid-cols-6 gap-2">
          <Field label="Ticker" required className="col-span-3 sm:col-span-2" error={errors?.ticker?.[0]}>
            <TickerAutocomplete
              value={ticker}
              cap={tickerCap}
              onChange={(value, cap) => {
                setTicker(value);
                setTickerCap(cap);
              }}
            />
          </Field>
          <Field label="Side" required className="col-span-3 sm:col-span-2">
            <div className="grid h-9 grid-cols-2 rounded-lg bg-muted p-0.5">
              {(['LONG', 'SHORT'] as const).map((side) => (
                <button
                  key={side}
                  type="button"
                  onClick={() => setDirection(side)}
                  className={cn(
                    'rounded-md text-xs font-semibold transition',
                    direction === side
                      ? side === 'LONG'
                        ? 'bg-emerald-500 text-emerald-950'
                        : 'bg-red-600 text-white'
                      : 'text-muted-foreground'
                  )}
                >
                  {side === 'LONG' ? 'Long' : 'Short'}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Date & time" hint="your time" required className="col-span-6 sm:col-span-2" error={errors?.tradeDate?.[0]}>
            <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Entry" className="col-span-2">
            <input inputMode="decimal" value={entry} onChange={(e) => setEntry(e.target.value)} placeholder="1.12" className={cn(inputClass, 'font-mono')} />
          </Field>
          <Field label="Exit" className="col-span-2">
            <input inputMode="decimal" value={exit} onChange={(e) => setExit(e.target.value)} placeholder="0.93" className={cn(inputClass, 'font-mono')} />
          </Field>
          <Field label="Size" className="col-span-2">
            <input inputMode="numeric" value={size} onChange={(e) => setSize(e.target.value)} placeholder="6,000" className={cn(inputClass, 'font-mono')} />
          </Field>
        </div>

        <div
          className={cn(
            'flex items-center justify-between rounded-lg border px-3 py-2.5',
            pnl == null
              ? 'border-border/70'
              : pnl >= 0
              ? 'border-emerald-500/50 bg-emerald-500/10'
              : 'border-red-500/50 bg-red-500/10'
          )}
        >
          <span className="text-xs text-muted-foreground">
            {pnlOverride ? 'P&L (entered)' : 'P&L (from entry, exit, size)'}
          </span>
          <span
            className={cn(
              'font-mono text-lg font-bold',
              pnl == null ? 'text-muted-foreground' : pnl >= 0 ? 'text-emerald-500' : 'text-red-500'
            )}
          >
            {money(pnl, { sign: true })}
            {pnlPctValue != null && Number.isFinite(pnlPctValue) && !pnlOverride && (
              <span className="ml-1 text-sm">({pct(pnlPctValue)})</span>
            )}
          </span>
        </div>

        <TagPicker label="Setup" tone="setup" options={allSetups} selected={setups} onChange={setSetups} />
        <TagPicker label="Mistakes" tone="mistake" options={allMistakes} selected={mistakes} onChange={setMistakes} />

        <Field label="Emotional state">
          <div className="flex flex-wrap gap-1.5">
            {EMOTIONAL_STATES.map((state) => (
              <button
                key={state}
                type="button"
                onClick={() => setEmotion(emotion === state ? '' : state)}
                className={cn(
                  'rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset transition',
                  emotion === state
                    ? 'bg-emerald-500/20 text-emerald-700 ring-emerald-500/50 dark:text-emerald-300'
                    : 'text-muted-foreground ring-border hover:text-card-foreground'
                )}
              >
                {state}
              </button>
            ))}
          </div>
        </Field>

        <Field label="Thesis / notes">
          <textarea
            name="tradeThesis"
            defaultValue={initial?.tradeThesis ?? ''}
            rows={3}
            placeholder="Why you took it, what you saw…"
            className={cn(inputClass, 'h-auto py-2')}
          />
        </Field>

        {more ? (
          <>
            <Field label="Execution">
              <textarea name="executionQuality" defaultValue={initial?.executionQuality ?? ''} rows={2} className={cn(inputClass, 'h-auto py-2')} />
            </Field>
            <Field label="Lessons">
              <textarea name="lessonsLearned" defaultValue={initial?.lessonsLearned ?? ''} rows={2} className={cn(inputClass, 'h-auto py-2')} />
            </Field>
            <Field label="P&L override" hint="Only if fees or partials make the computed number wrong">
              <input inputMode="decimal" value={pnlOverride} onChange={(e) => setPnlOverride(e.target.value)} placeholder={computed != null ? String(computed) : '-1140'} className={cn(inputClass, 'font-mono')} />
            </Field>
          </>
        ) : (
          <button type="button" onClick={() => setMore(true)} className="text-xs font-semibold text-sky-600 hover:underline dark:text-sky-400">
            + Execution, lessons, P&L override
          </button>
        )}

        <Field label="Chart screenshots">
          <div className="space-y-2">
            {initial?.images
              .filter((img) => !removeImages.includes(img.id))
              .map((img) => (
                <div key={img.id} className="relative overflow-hidden rounded-lg border border-border/70">
                  <img src={`/resources/journal-images/${img.id}`} alt="" className="max-h-32 w-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setRemoveImages((ids) => [...ids, img.id])}
                    className="absolute right-1.5 top-1.5 rounded-md bg-black/70 p-1 text-white hover:bg-red-600"
                    aria-label="Remove image"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              ))}
            {files.map((file, i) => (
              <div key={i} className="flex items-center gap-2 rounded-lg border border-border/70 px-3 py-2 text-xs">
                <ImagePlus className="size-3.5 text-muted-foreground" />
                <span className="truncate">{file.name}</span>
                <button type="button" onClick={() => setFiles((f) => f.filter((_, j) => j !== i))} className="ml-auto text-muted-foreground hover:text-red-500" aria-label="Remove">
                  <X className="size-3.5" />
                </button>
              </div>
            ))}
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-border px-3 py-3 text-xs text-muted-foreground transition hover:border-sky-500/60 hover:text-card-foreground">
              <ImagePlus className="size-4" /> Add screenshot (optional)
              <input
                type="file"
                accept="image/*"
                multiple
                className="sr-only"
                onChange={(e) => {
                  const picked = Array.from(e.target.files ?? []);
                  setFiles((f) => [...f, ...picked]);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </Field>

        <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
          <button type="button" onClick={onClose} className="h-10 rounded-lg border border-border px-4 text-sm font-semibold transition hover:bg-accent">
            Cancel
          </button>
          <button
            type="submit"
            disabled={save.state !== 'idle' || !ticker}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-emerald-400 px-5 text-sm font-bold text-emerald-950 transition hover:bg-emerald-300 disabled:opacity-60"
          >
            {save.state !== 'idle' && <Loader2 className="size-4 animate-spin" />}
            {initial ? 'Save changes' : 'Save trade'}
          </button>
        </div>
      </form>
    </PanelShell>
  );
}

const inputClass =
  'h-9 w-full rounded-lg border border-border bg-muted/40 px-3 text-[13px] placeholder:text-muted-foreground/70 focus:border-sky-500 focus:bg-transparent focus:outline-none focus:ring-2 focus:ring-sky-500/30';

function Field({
  label,
  required,
  hint,
  error,
  className,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className}>
      <p className="mb-1 text-xs font-semibold">
        {label}
        {required && <span className="text-red-500"> *</span>}
        {hint && <span className="ml-1 font-normal text-muted-foreground">— {hint}</span>}
      </p>
      {children}
      {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
    </div>
  );
}

function TagPicker({
  label,
  tone,
  options,
  selected,
  onChange,
}: {
  label: string;
  tone: 'setup' | 'mistake';
  options: string[];
  selected: string[];
  onChange: (tags: string[]) => void;
}) {
  const [adding, setAdding] = React.useState(false);
  const [draft, setDraft] = React.useState('');
  const toggle = (tag: string) =>
    onChange(selected.includes(tag) ? selected.filter((t) => t !== tag) : [...selected, tag]);
  const on =
    tone === 'setup'
      ? 'bg-sky-500/20 text-sky-800 ring-sky-500/50 dark:text-sky-200'
      : 'bg-red-500/20 text-red-700 ring-red-500/50 dark:text-red-300';
  return (
    <Field label={label}>
      <div className="flex flex-wrap gap-1.5">
        {options.map((tag) => (
          <button
            key={tag}
            type="button"
            onClick={() => toggle(tag)}
            className={cn(
              'rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset transition',
              selected.includes(tag) ? on : 'text-muted-foreground ring-border hover:text-card-foreground'
            )}
          >
            {tag}
          </button>
        ))}
        {adding ? (
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => setAdding(false)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                const tag = draft.trim();
                if (tag && !selected.includes(tag)) onChange([...selected, tag]);
                setDraft('');
                setAdding(false);
              } else if (e.key === 'Escape') {
                e.stopPropagation();
                setAdding(false);
              }
            }}
            maxLength={40}
            placeholder="New tag"
            className="h-6 w-28 rounded-md border border-border bg-transparent px-2 text-xs focus:border-sky-500 focus:outline-none"
          />
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="rounded-md px-2 py-0.5 text-xs text-muted-foreground ring-1 ring-inset ring-border hover:text-card-foreground"
            aria-label={`Add ${label.toLowerCase()} tag`}
          >
            +
          </button>
        )}
      </div>
    </Field>
  );
}

/** Symbol search over the app's ticker universe, with market caps. */
function TickerAutocomplete({
  value,
  cap,
  onChange,
}: {
  value: string;
  cap: number | null;
  onChange: (ticker: string, cap: number | null) => void;
}) {
  const search = useFetcher<{ results: SymbolSuggestion[] }>();
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(0);
  const timer = React.useRef<number | undefined>(undefined);
  const results = open && value ? search.data?.results ?? [] : [];

  const query = (q: string) => {
    window.clearTimeout(timer.current);
    if (!q) return;
    timer.current = window.setTimeout(() => search.load(`/resources/symbol-search?q=${encodeURIComponent(q)}`), 150);
  };
  const pick = (s: SymbolSuggestion) => {
    onChange(s.ticker, s.marketCap);
    setOpen(false);
  };

  return (
    <div className="relative">
      <input
        value={value}
        onChange={(e) => {
          const v = e.target.value.toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
          onChange(v, null);
          setOpen(true);
          setActive(0);
          query(v);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (!results.length) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((i) => Math.min(results.length - 1, i + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => Math.max(0, i - 1));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            pick(results[active]);
          }
        }}
        placeholder="LIDR"
        autoComplete="off"
        className={cn(inputClass, 'font-mono font-bold uppercase', cap != null && 'pr-14')}
      />
      {cap != null && (
        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 font-mono text-[11px] text-muted-foreground">
          {formatMarketCap(cap)}
        </span>
      )}
      {results.length > 0 && (
        <ul className="absolute left-0 top-full z-20 mt-1 w-64 overflow-hidden rounded-lg border border-border bg-popover py-1 text-popover-foreground shadow-xl">
          {results.map((s, i) => (
            <li key={s.ticker}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(s);
                }}
                className={cn('flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs', i === active && 'bg-accent')}
              >
                <span className="w-14 font-mono font-bold">{s.ticker}</span>
                <span className="w-12 font-mono text-muted-foreground">{formatMarketCap(s.marketCap) ?? ''}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{s.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ============================================================== Shell */

function PanelShell({
  title,
  icon,
  actions,
  onClose,
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-card text-card-foreground">
      <div className="flex items-center gap-2 border-b border-border/70 px-5 py-3.5">
        {icon && (
          <span className="flex size-6 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
            {icon}
          </span>
        )}
        <h2 className="text-base font-bold">{title}</h2>
        <span className="ml-auto">{actions}</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="rounded-md p-1 text-muted-foreground transition hover:bg-accent hover:text-card-foreground"
        >
          <X className="size-4" />
        </button>
      </div>
      <div className="scrollbar-slim min-h-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  );
}

function NavButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="rounded-md border border-border p-1 transition hover:bg-accent disabled:opacity-40"
    >
      {children}
    </button>
  );
}
