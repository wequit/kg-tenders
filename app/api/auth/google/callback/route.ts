import { NextRequest, NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { makeSession, AUTH_COOKIE, sessionCookie } from '@/lib/auth';
import { createUser } from '@/lib/users';

// Вход через Google, шаг 2: Google вернул код — меняем его на id_token и находим или создаём пользователя.
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const fail = () => NextResponse.redirect(new URL('/login?e=google', req.url), 303);
  const state = req.cookies.get('g_state')?.value;
  if (!p.get('code') || !state || p.get('state') !== state) return fail();
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: p.get('code')!, client_id: process.env.GOOGLE_CLIENT_ID || '', client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
      redirect_uri: `${req.nextUrl.origin}/api/auth/google/callback`, grant_type: 'authorization_code',
    }),
  });
  if (!r.ok) return fail();
  const { id_token } = await r.json();
  // Токен получен напрямую от Google по HTTPS, поэтому подпись можно не проверять (так советует Google).
  let info: { sub?: string; email?: string; email_verified?: boolean; name?: string; aud?: string };
  try { info = JSON.parse(Buffer.from(String(id_token).split('.')[1], 'base64url').toString()); } catch { return fail(); }
  if (!info.sub || info.aud !== process.env.GOOGLE_CLIENT_ID) return fail();
  await ensureSchema();
  const email = info.email_verified ? info.email?.toLowerCase() ?? null : null;
  // Тот же человек мог раньше зарегистрироваться по почте — тогда привязываем Google к его записи.
  const [u] = await sql.query('select tg_id::text from users where google_sub = $1 or ($2::text is not null and lower(email) = $2) order by (google_sub = $1) is true desc limit 1', [info.sub, email]);
  let id: string;
  if (u) {
    id = u.tg_id;
    // Вход через Google не требует подтверждения админом.
    await sql.query("update users set google_sub = $2, email = coalesce(email, $3), role = case when role = 'pending' then 'member' else role end, last_login = now() where tg_id = $1", [id, info.sub, email]);
  } else {
    id = (await createUser({ name: info.name || email?.split('@')[0] || 'Google', email, google_sub: info.sub, trusted: true })).tg_id;
  }
  const res = NextResponse.redirect(new URL('/', req.url), 303);
  res.cookies.set(AUTH_COOKIE, makeSession(id), sessionCookie);
  res.cookies.delete('g_state');
  return res;
}
