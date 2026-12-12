import { NextRequest } from 'next/server';
import { memberUser } from './auth';
import { hasToken } from './token';
import { defaultOwner } from './matchrun';

// Доступ для сборщика и Claude: Bearer INGEST_TOKEN или ?key=INGEST_TOKEN (удобно открыть ссылкой в браузере).
export const hasKey = (req: NextRequest) =>
  hasToken(req) || (!!process.env.INGEST_TOKEN && req.nextUrl.searchParams.get('key') === process.env.INGEST_TOKEN);

export async function memberOrKey(req: NextRequest) {
  if (hasKey(req)) return { name: 'robot', tg_id: '' };
  return memberUser();
}
// Чьи прайсы и сверку смотреть: свой пользователь; запрос по ключу — ?owner= или первый админ.
export async function ownerOf(req: NextRequest): Promise<string | null> {
  if (hasKey(req)) return req.nextUrl.searchParams.get('owner') || (await defaultOwner());
  const me = await memberUser();
  return me ? me.tg_id : null;
}
