import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { makeSession, AUTH_COOKIE } from '@/lib/auth';

// Шаг 3: сайт спрашивает, нажал ли человек Start в боте. Если да — ставим куку входа.
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get('code') || '';
  const [row] = await sql.query(
    "select tg_id::text from login_codes where code = $1 and tg_id is not null and created_at > now() - interval '15 minutes'", [code]);
  if (!row) return NextResponse.json({ ok: false });
  await sql.query('delete from login_codes where code = $1', [code]);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(AUTH_COOKIE, makeSession(row.tg_id), { httpOnly: true, sameSite: 'lax', secure: true, maxAge: 60 * 60 * 24 * 180, path: '/' });
  return res;
}
