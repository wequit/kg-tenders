import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';

// Вход через Google, шаг 1: отправляем на страницу согласия Google.
// Нужны переменные окружения GOOGLE_CLIENT_ID и GOOGLE_CLIENT_SECRET (инструкция в README).
export async function GET(req: NextRequest) {
  const id = process.env.GOOGLE_CLIENT_ID;
  if (!id) return NextResponse.redirect(new URL('/login?e=google_off', req.url), 303);
  const state = randomBytes(16).toString('base64url');
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: id, response_type: 'code', scope: 'openid email profile', state, prompt: 'select_account',
    redirect_uri: `${req.nextUrl.origin}/api/auth/google/callback`,
  }).toString();
  const res = NextResponse.redirect(url, 303);
  res.cookies.set('g_state', state, { httpOnly: true, sameSite: 'lax', secure: true, maxAge: 600, path: '/' });
  return res;
}
