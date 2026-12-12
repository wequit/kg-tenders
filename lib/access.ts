import { NextRequest } from 'next/server';
import { memberUser } from './auth';
import { hasToken } from './token';

// Доступ для сборщика и Claude: Bearer INGEST_TOKEN или ?key=INGEST_TOKEN (удобно открыть ссылкой в браузере).
export const hasKey = (req: NextRequest) =>
  hasToken(req) || (!!process.env.INGEST_TOKEN && req.nextUrl.searchParams.get('key') === process.env.INGEST_TOKEN);

export async function memberOrKey(req: NextRequest) {
  if (hasKey(req)) return { name: 'robot' };
  return memberUser();
}
