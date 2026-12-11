import { NextRequest, NextResponse } from 'next/server';
import { makeToken, AUTH_COOKIE } from '@/lib/auth';

// Вход по общему паролю команды. Имя нужно, чтобы видеть, кто что отметил.
export async function POST(req: NextRequest) {
  const form = await req.formData();
  const name = String(form.get('name') || '').trim().slice(0, 40);
  const password = String(form.get('password') || '');
  const url = new URL('/', req.url);
  if (!name || !process.env.TEAM_PASSWORD || password !== process.env.TEAM_PASSWORD) {
    return NextResponse.redirect(new URL('/login?e=1', req.url), 303);
  }
  const res = NextResponse.redirect(url, 303);
  res.cookies.set(AUTH_COOKIE, makeToken(name), { httpOnly: true, sameSite: 'lax', secure: true, maxAge: 60 * 60 * 24 * 180, path: '/' });
  return res;
}
