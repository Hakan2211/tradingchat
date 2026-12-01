/**
 * Refresh market caps once, by hand: `npm run news:caps`.
 *
 * The server does this daily at 06:00 ET (and at boot when caps are stale)
 * behind NEWS_INGEST_ENABLED. This is for a fresh database, or to check the
 * screener still answers. See app/utils/news/market-cap.server.ts.
 */
import 'dotenv/config';
import { prisma } from '../app/utils/db.server';
import { refreshMarketCaps } from '../app/utils/news/market-cap.server';
import { MICRO_CAP_MAX, SMALL_CAP_MAX } from '../app/utils/news/constants';

const result = await refreshMarketCaps();
console.log('caps refreshed:', result);

const [micro, small, large, unknown] = await Promise.all([
  prisma.symbolUniverse.count({ where: { marketCap: { lt: MICRO_CAP_MAX } } }),
  prisma.symbolUniverse.count({ where: { marketCap: { gte: MICRO_CAP_MAX, lt: SMALL_CAP_MAX } } }),
  prisma.symbolUniverse.count({ where: { marketCap: { gte: SMALL_CAP_MAX } } }),
  prisma.symbolUniverse.count({ where: { marketCap: null } }),
]);
console.log({ micro, small, large, unknown });
await prisma.$disconnect();
