import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';

const COOKIE = 'kt_user';
const secret = () => process.env.AUTH_SECRET || process.env.TEAM_PASSWORD || 'dev';

function sign(name: string) {
  return createHmac('sha256', secret()).update(name).digest('base64url');
}
export function makeToken(name: string) {
  return Buffer.from(name).toString('base64url') + '.' + sign(name);
}
export function readToken(tok?: string): string | null {
  if (!tok) return null;
  const [b, s] = tok.split('.');
  if (!b || !s) return null;
  const name = Buffer.from(b, 'base64url').toString();
  const a = Buffer.from(sign(name)), c = Buffer.from(s);
  return a.length === c.length && timingSafeEqual(a, c) ? name : null;
}
export async function currentUser() {
  return readToken((await cookies()).get(COOKIE)?.value);
}
export const AUTH_COOKIE = COOKIE;
