// app/routes/resources/news-desk.tsx
import { type LoaderFunctionArgs, data } from 'react-router';
import { requireNewsAccess } from '#/utils/news.server';
import { deskMode, getDeskDecisions } from '#/utils/news/desk.server';
import type { NewsDeskData } from '#/utils/news/desk-rules';

/**
 * The News Desk's decision log, for staff to judge its taste before it is
 * allowed to post (NEWS_DESK_MODE=shadow) and to audit it afterwards.
 * Staff only: it is a moderation tool, not a member feature.
 */
export async function loader({ request }: LoaderFunctionArgs) {
  const { isStaff } = await requireNewsAccess(request);
  if (!isStaff) throw data({ error: 'Staff only' }, { status: 403 });
  const payload: NewsDeskData = {
    mode: deskMode(),
    mainRoom: process.env.NEWS_DESK_MAIN_ROOM?.trim() || 'Main',
    flashRoom: process.env.NEWS_DESK_FLASH_ROOM?.trim() || null,
    decisions: await getDeskDecisions(),
  };
  return payload;
}
