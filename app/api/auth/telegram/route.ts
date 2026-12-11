import { NextRequest, NextResponse } from 'next/server';
import { ensureSchema } from '@/lib/db';
import { upsertUser } from '@/lib/users';
import { checkTelegram, makeSession, AUTH_COOKIE } from '@/lib/auth';

// Сюда Telegram возвращает пользователя после нажатия «Войти через Telegram».
// Первый вошедший становится админом, остальные ждут его подтверждения.
export async function GET(req: NextRequest) {
  const params = Object.fromEntries(req.nextUrl.searchParams) as Record<string, string>;
  if (!checkTelegram(params)) return NextResponse.redirect(new URL('/login?e=1', req.url), 303);
  await ensureSchema();
  const name = [params.first_name, params.last_name].filter(Boolean).join(' ') || params.username || params.id;
  await upsertUser({ id: params.id, name, username: params.username, photo_url: params.photo_url });
  const res = NextResponse.redirect(new URL('/', req.url), 303);
  res.cookies.set(AUTH_COOKIE, makeSession(params.id), { httpOnly: true, sameSite: 'lax', secure: true, maxAge: 60 * 60 * 24 * 180, path: '/' });
  return res;
}
