/**
 * Show what DilutionTracker actually returns, endpoint by endpoint.
 *
 *   npm run dt:probe -- CGIX              free endpoints + plan usage
 *   npm run dt:probe -- CGIX --metered    also float / cash / rating
 *
 * --metered SPENDS QUOTA: each metered endpoint counts the ticker against the
 * month's allowance (rating: 20 tickers). Probe a ticker the community is
 * going to look at anyway. Bypasses the cache and writes nothing.
 */
import 'dotenv/config';
import { DT_BASE_URL, DT_ENDPOINTS, DT_FREE_ENDPOINTS, DT_METERED_ENDPOINTS } from '../app/utils/dilution-tracker.server';

const key = process.env.DILUTIONTRACKER_API_KEY;
if (!key) {
  console.error('Set DILUTIONTRACKER_API_KEY in .env first.');
  process.exit(1);
}
const ticker = (process.argv[2] ?? '').toUpperCase();
if (!ticker || ticker.startsWith('-')) {
  console.error('Usage: npm run dt:probe -- TICKER [--metered]');
  process.exit(1);
}
const metered = process.argv.includes('--metered');

async function show(label: string, path: string) {
  const response = await fetch(`${DT_BASE_URL}${path}`, {
    headers: { 'x-api-key': key!, accept: 'application/json' },
  });
  const text = await response.text();
  console.log(`\n══ ${label}  ${response.status}  ${path}`);
  console.log(text.length > 2500 ? `${text.slice(0, 2500)}… (${text.length} bytes)` : text);
}

await show('usage', '/v2/me/usage');
for (const name of DT_FREE_ENDPOINTS) await show(name, DT_ENDPOINTS[name].path(ticker));
await show('recent S-1s', '/v2/dilution/s1');
if (metered) {
  for (const name of DT_METERED_ENDPOINTS) await show(name, DT_ENDPOINTS[name].path(ticker));
} else {
  console.log('\n(metered endpoints skipped -- pass --metered to spend quota on them)');
}
