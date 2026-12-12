import { NextRequest, NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { makeSession, AUTH_COOKIE, sessionCookie } from '@/lib/auth';
import { hashPassword, checkPassword, createUser } from '@/lib/users';

// Вход и регистрация по почте и паролю (форма на /login).
// Новый пользователь, как и через Telegram, ждёт подтверждения админа на странице «Команда».
export async function POST(req: NextRequest) {
  const f = await req.formData();
  const mode = String(f.get('mode') || 'login');
  const email = String(f.get('email') || '').trim().toLowerCase();
  const password = String(f.get('password') || '');
  const name = String(f.get('name') || '').trim().slice(0, 60);
  const back = (e: string) => NextResponse.redirect(new URL(`/login?e=${e}&m=${mode}`, req.url), 303);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) return back('email');
  if (password.length < 8 || password.length > 200) return back('short');
  await ensureSchema();
  const [u] = await sql.query('select tg_id::text, pass_hash from users where lower(email) = $1', [email]);
  let id: string;
  if (mode === 'register') {
    if (u) return back('exists');
    id = (await createUser({ name: name || email.split('@')[0], email, pass_hash: hashPassword(password) })).tg_id;
  } else {
    if (!u || !checkPassword(password, u.pass_hash)) return back('wrong');
    id = u.tg_id;
    await sql.query('update users set last_login = now() where tg_id = $1', [id]);
  }
  const res = NextResponse.redirect(new URL('/', req.url), 303);
  res.cookies.set(AUTH_COOKIE, makeSession(id), sessionCookie);
  return res;
}
