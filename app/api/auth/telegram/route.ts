import { NextRequest, NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { checkTelegram, makeSession, AUTH_COOKIE } from '@/lib/auth';

// Сюда Telegram возвращает пользователя после нажатия «Войти через Telegram».
// Первый вошедший становится админом, остальные ждут его подтверждения.
export async function GET(req: NextRequest) {
  const params = Object.fromEntries(req.nextUrl.searchParams) as Record<string, string>;
  if (!checkTelegram(params)) return NextResponse.redirect(new URL('/login?e=1', req.url), 303);
  await ensureSchema();
  const name = [params.first_name, params.last_name].filter(Boolean).join(' ') || params.username || params.id;
  await sql.query(
    `insert into users (tg_id, name, username, photo_url, role, last_login)
     values ($1, $2, $3, $4, case when exists (select 1 from users) then 'pending' else 'admin' end, now())
     on conflict (tg_id) do update set name = $2, username = $3, photo_url = $4, last_login = now()`,
    [params.id, name, params.username ?? null, params.photo_url ?? null],
  );
  const res = NextResponse.redirect(new URL('/', req.url), 303);
  res.cookies.set(AUTH_COOKIE, makeSession(params.id), { httpOnly: true, sameSite: 'lax', secure: true, maxAge: 60 * 60 * 24 * 180, path: '/' });
  return res;
}
