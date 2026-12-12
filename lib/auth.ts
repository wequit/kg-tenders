import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { sql, ensureSchema } from './db';

export const AUTH_COOKIE = 'kt_session';
const secret = () => process.env.AUTH_SECRET || 'dev';

export type User = { tg_id: string; name: string; username: string | null; role: 'admin' | 'member' | 'pending' | 'guest' };
// Гость: без записи в базе, только просмотр тендеров.
export const GUEST: User = { tg_id: '0', name: 'Гость', username: null, role: 'guest' };

const sign = (v: string) => createHmac('sha256', secret()).update(v).digest('base64url');
const eq = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export const makeSession = (tgId: string) => `${tgId}.${sign(tgId)}`;
function readSession(tok?: string) {
  if (!tok) return null;
  const [id, s] = tok.split('.');
  return id && s && eq(sign(id), s) ? id : null;
}

// Текущий пользователь из куки (с ролью из базы).
export async function currentUser(): Promise<User | null> {
  const id = readSession((await cookies()).get(AUTH_COOKIE)?.value);
  if (!id) return null;
  if (id === 'guest') return GUEST;
  await ensureSchema();
  const [u] = await sql.query('select tg_id::text, name, username, role from users where tg_id = $1', [id]);
  return (u as User) ?? null;
}
// Пользователь, которого админ уже подтвердил.
export async function memberUser() {
  const u = await currentUser();
  return u && u.role !== 'pending' && u.role !== 'guest' ? u : null;
}
// Кто может смотреть тендеры: участник команды или гость.
export async function viewerUser() {
  const u = await currentUser();
  return u && u.role !== 'pending' ? u : null;
}
export const sessionCookie = { httpOnly: true, sameSite: 'lax' as const, secure: true, maxAge: 60 * 60 * 24 * 180, path: '/' };

// Проверка подписи данных от виджета «Войти через Telegram».
// https://core.telegram.org/widgets/login#checking-authorization
export function checkTelegram(params: Record<string, string>) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || !params.hash || !params.id) return false;
  const check = Object.keys(params).filter((k) => k !== 'hash').sort().map((k) => `${k}=${params[k]}`).join('\n');
  const key = createHash('sha256').update(token).digest();
  const hash = createHmac('sha256', key).update(check).digest('hex');
  const fresh = Date.now() / 1000 - Number(params.auth_date) < 86400;
  return fresh && eq(hash, params.hash);
}
