/** Client-safe journal payload types. */

export type JournalTradeDetail = {
  id: string;
  ticker: string;
  direction: 'LONG' | 'SHORT';
  outcome: 'WIN' | 'LOSS' | 'BREAKEVEN';
  tradeDate: string;
  entryPrice: number | null;
  exitPrice: number | null;
  positionSize: number | null;
  pnl: number | null;
  tradeThesis: string | null;
  executionQuality: string | null;
  lessonsLearned: string | null;
  emotionalState: string | null;
  setups: string[];
  mistakes: string[];
  otherTags: string[];
  images: { id: string; caption: string | null }[];
  marketCap: number | null;
};

export type SymbolSuggestion = { ticker: string; name: string; marketCap: number | null };

export type JournalSaveResult =
  | { ok: true; id: string; deleted?: boolean }
  | { ok: false; errors: Record<string, string[] | undefined> };
