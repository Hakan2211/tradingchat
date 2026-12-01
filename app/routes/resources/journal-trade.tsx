// app/routes/resources/journal-trade.tsx
import { type ActionFunctionArgs, type LoaderFunctionArgs, data } from 'react-router';
import { parseFormData } from '@mjackson/form-data-parser';
import { z } from 'zod';
import type { TagType } from '@prisma/client';
import { prisma } from '#/utils/db.server';
import { requireUserId } from '#/utils/auth.server';
import { processImage } from '#/utils/image.server';
import { deleteImageFromR2, uploadJournalImageToR2 } from '#/utils/r2.server';
import { computePnl, outcomeFromPnl } from '#/utils/journal/stats';
import type { JournalTradeDetail } from '#/utils/journal/types';

/**
 * One trade, for the journal's side panel and quick-entry sheet.
 *
 *   GET  ?id=…                        the full trade (owner only)
 *   POST _intent=create|update|delete multipart, images optional
 *
 * Every query is scoped by userId, including the image deletions -- an image id
 * from someone else's trade is simply not found, never deleted.
 *
 * Unlike the original /journal/new form this one saves entry, exit, size,
 * tags and emotional state, which the schema always had columns for. Images
 * are optional here: a trade logged at 09:45 between fills should not wait on
 * a screenshot. The full-page form still exists for long-form write-ups.
 */

export async function loader({ request }: LoaderFunctionArgs) {
  const userId = await requireUserId(request);
  const id = new URL(request.url).searchParams.get('id');
  if (!id) throw data({ error: 'id required' }, { status: 400 });

  const trade = await prisma.tradeEntry.findFirst({
    where: { id, userId },
    include: {
      images: { orderBy: { imageOrder: 'asc' }, select: { id: true, caption: true } },
      tags: { select: { tagName: true, tagType: true } },
    },
  });
  if (!trade) throw data({ error: 'Not found' }, { status: 404 });

  const company = await prisma.symbolUniverse.findUnique({
    where: { ticker: trade.ticker },
    select: { marketCap: true },
  });

  const detail: JournalTradeDetail = {
    id: trade.id,
    ticker: trade.ticker,
    direction: trade.direction,
    outcome: trade.outcome,
    tradeDate: trade.tradeDate.toISOString(),
    entryPrice: trade.entryPrice,
    exitPrice: trade.exitPrice,
    positionSize: trade.positionSize,
    pnl: trade.pnl,
    tradeThesis: trade.tradeThesis,
    executionQuality: trade.executionQuality,
    lessonsLearned: trade.lessonsLearned,
    emotionalState: trade.emotionalState,
    setups: tagsOf(trade.tags, 'SETUP'),
    mistakes: tagsOf(trade.tags, 'MISTAKE'),
    otherTags: trade.tags
      .filter((t) => t.tagType !== 'SETUP' && t.tagType !== 'MISTAKE')
      .map((t) => t.tagName),
    images: trade.images,
    marketCap: company?.marketCap ?? null,
  };
  return detail;
}

function tagsOf(tags: { tagName: string; tagType: TagType }[], type: TagType) {
  return tags.filter((t) => t.tagType === type).map((t) => t.tagName);
}

const optionalNumber = z.preprocess(
  (value) => (value === '' || value == null ? undefined : value),
  z.coerce.number().finite().optional()
);
const optionalText = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().max(5000).optional()
);
const tagList = z.preprocess((value) => {
  if (typeof value !== 'string' || !value) return [];
  try {
    return JSON.parse(value);
  } catch {
    return [];
  }
}, z.array(z.string().trim().min(1).max(40)).max(12));

const TradeFields = z.object({
  ticker: z.string().trim().min(1, 'Ticker is required').max(10).toUpperCase(),
  direction: z.enum(['LONG', 'SHORT']),
  tradeDate: z.string().datetime('Pick a date and time'),
  entryPrice: optionalNumber,
  exitPrice: optionalNumber,
  positionSize: optionalNumber,
  pnl: optionalNumber,
  outcome: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['WIN', 'LOSS', 'BREAKEVEN']).optional()),
  emotionalState: optionalText,
  tradeThesis: optionalText,
  executionQuality: optionalText,
  lessonsLearned: optionalText,
  setups: tagList,
  mistakes: tagList,
});

export async function action({ request }: ActionFunctionArgs) {
  const userId = await requireUserId(request);
  const formData = await parseFormData(request);
  const intent = formData.get('_intent');

  if (intent === 'delete') {
    const id = String(formData.get('id') ?? '');
    const trade = await prisma.tradeEntry.findFirst({
      where: { id, userId },
      select: { id: true, images: { select: { objectKey: true } } },
    });
    if (!trade) throw data({ error: 'Not found' }, { status: 404 });
    await prisma.tradeEntry.delete({ where: { id: trade.id } });
    await Promise.allSettled(trade.images.map((img) => deleteImageFromR2(img.objectKey)));
    return { ok: true as const, id: trade.id, deleted: true };
  }

  if (intent !== 'create' && intent !== 'update') {
    throw data({ error: 'Unknown intent' }, { status: 400 });
  }

  const parsed = TradeFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return data(
      { ok: false as const, errors: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }
  const fields = parsed.data;

  // Derive what the trader did not type.
  const pnl =
    fields.pnl ??
    computePnl(fields.direction, fields.entryPrice, fields.exitPrice, fields.positionSize) ??
    undefined;
  const outcome = fields.outcome ?? outcomeFromPnl(pnl ?? null) ?? 'BREAKEVEN';

  const files = formData
    .getAll('chartImage')
    .filter((file): file is File => file instanceof File && file.size > 0);
  const uploaded = await Promise.all(
    files.map(async (file) => {
      const { data: buffer, contentType } = await processImage(Buffer.from(await file.arrayBuffer()));
      return uploadJournalImageToR2(buffer, contentType, userId);
    })
  );

  const tags = [
    ...[...new Set(fields.setups)].map((tagName) => ({ tagName, tagType: 'SETUP' as const })),
    ...[...new Set(fields.mistakes)].map((tagName) => ({ tagName, tagType: 'MISTAKE' as const })),
  ];

  const values = {
    ticker: fields.ticker,
    direction: fields.direction,
    outcome,
    tradeDate: new Date(fields.tradeDate),
    entryPrice: fields.entryPrice ?? null,
    exitPrice: fields.exitPrice ?? null,
    positionSize: fields.positionSize ?? null,
    pnl: pnl ?? null,
    emotionalState: fields.emotionalState ?? null,
    tradeThesis: fields.tradeThesis ?? null,
    executionQuality: fields.executionQuality ?? null,
    lessonsLearned: fields.lessonsLearned ?? null,
  };

  if (intent === 'create') {
    const trade = await prisma.tradeEntry.create({
      data: {
        ...values,
        userId,
        tags: { create: tags },
        images: {
          create: uploaded.map((img, index) => ({ objectKey: img.objectKey, imageOrder: index })),
        },
      },
      select: { id: true },
    });
    return { ok: true as const, id: trade.id };
  }

  // update
  const id = String(formData.get('id') ?? '');
  const existing = await prisma.tradeEntry.findFirst({
    where: { id, userId },
    select: { id: true, images: { select: { id: true, objectKey: true, imageOrder: true } } },
  });
  if (!existing) throw data({ error: 'Not found' }, { status: 404 });

  const deleteIds = new Set(formData.getAll('imagesToDelete').map(String));
  // Scoped to THIS trade's images: an id from elsewhere is ignored.
  const toDelete = existing.images.filter((img) => deleteIds.has(img.id));
  const nextOrder = Math.max(-1, ...existing.images.map((img) => img.imageOrder)) + 1;

  await prisma.$transaction([
    prisma.tradeEntry.update({ where: { id: existing.id }, data: values }),
    // STRATEGY / EMOTION / CONTEXT tags from the long form are kept.
    prisma.tradeTag.deleteMany({
      where: { tradeEntryId: existing.id, tagType: { in: ['SETUP', 'MISTAKE'] } },
    }),
    prisma.tradeTag.createMany({ data: tags.map((t) => ({ ...t, tradeEntryId: existing.id })) }),
    prisma.tradeImage.deleteMany({ where: { id: { in: toDelete.map((img) => img.id) }, tradeEntryId: existing.id } }),
    prisma.tradeImage.createMany({
      data: uploaded.map((img, index) => ({
        tradeEntryId: existing.id,
        objectKey: img.objectKey,
        imageOrder: nextOrder + index,
      })),
    }),
  ]);
  await Promise.allSettled(toDelete.map((img) => deleteImageFromR2(img.objectKey)));
  return { ok: true as const, id: existing.id };
}
