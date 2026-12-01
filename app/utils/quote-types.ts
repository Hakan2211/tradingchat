/** Client-safe quote shape; produced by app/utils/quotes.server.ts. */
export type Quote = {
  ticker: string;
  price: number | null;
  changePct: number | null;
  volume: number | null;
  previousClose: number | null;
  /** "Pre Market", "Market Open", "After Hours", "Closed". */
  marketStatus: string | null;
  asOf: string | null;
};

export function formatPrice(price: number | null | undefined): string {
  if (price == null || !Number.isFinite(price)) return '—';
  return `$${price >= 1 ? price.toFixed(2) : price.toFixed(4).replace(/0+$/, '').replace(/\.$/, '.00')}`;
}

export function formatVolume(volume: number | null | undefined): string {
  if (volume == null || !Number.isFinite(volume)) return '—';
  return Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(volume);
}
