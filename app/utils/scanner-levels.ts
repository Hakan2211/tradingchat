/**
 * Read entry / target / stop out of a scanner entry's free-text price levels.
 *
 * Staff write levels as prose ("entry under 1.7 and target 2.4"), and the
 * schema stores it as one string. Rather than migrate and retype every entry,
 * the Scanner parses what it can for the level ladder and falls back to the
 * text as written. The form's placeholder nudges new entries toward the
 * parseable shape: "Entry < 1.70 · Target 2.40 · Stop 1.45".
 */

export type Levels = {
  entry: number | null;
  /** '<' buy below, '>' buy above (breakout), null = at. */
  entryDirection: '<' | '>' | null;
  target: number | null;
  stop: number | null;
};

const NUMBER = String.raw`\$?(\d+(?:\.\d+)?)`;

function find(text: string, words: string): RegExpMatchArray | null {
  // word, then optional comparator/preposition, then the number
  const re = new RegExp(
    String.raw`\b(?:${words})\b[\s:=@-]*(<|>|under|below|above|over|at|near|around|sub|by)?\s*${NUMBER}`,
    'i'
  );
  return text.match(re);
}

export function parseLevels(text: string | null | undefined): Levels | null {
  if (!text) return null;
  const entry = find(text, 'entry|buy|long|bid|add');
  const target = find(text, 'target|targets|tp|pt|take profit|sell');
  const stop = find(text, 'stop|sl|stop loss|risk|invalidat\w*');

  const levels: Levels = {
    entry: entry ? Number(entry[2]) : null,
    entryDirection: entry
      ? /<|under|below|sub/i.test(entry[1] ?? '')
        ? '<'
        : /\>|above|over/i.test(entry[1] ?? '')
        ? '>'
        : null
      : null,
    target: target ? Number(target[2]) : null,
    stop: stop ? Number(stop[2]) : null,
  };
  const found = [levels.entry, levels.target, levels.stop].filter((v) => v != null).length;
  return found >= 1 ? levels : null;
}

export function formatLevels(levels: Levels): string {
  return [
    levels.entry != null ? `Entry ${levels.entryDirection ?? ''}${levels.entryDirection ? ' ' : ''}${levels.entry}` : null,
    levels.target != null ? `Target ${levels.target}` : null,
    levels.stop != null ? `Stop ${levels.stop}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}
