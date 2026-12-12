import { NextRequest, NextResponse } from 'next/server';
import { makeSession, AUTH_COOKIE, sessionCookie } from '@/lib/auth';

// Вход как гость: только просмотр тендеров, без регистрации.
export async function POST(req: NextRequest) {
  const res = NextResponse.redirect(new URL('/', req.url), 303);
  res.cookies.set(AUTH_COOKIE, makeSession('guest'), sessionCookie);
  return res;
}
