import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { sql } from './db';

const NEW_ROLE = "case when exists (select 1 from users) then 'pending' else 'admin' end";

// Пароль: scrypt с солью, хранится как s$<соль>$<хеш>.
export function hashPassword(p: string) {
  const salt = randomBytes(16).toString('base64url');
  return `s$${salt}$${scryptSync(p, salt, 32).toString('base64url')}`;
}
export function checkPassword(p: string, stored: string | null) {
  const [k, salt, h] = (stored || '').split('$');
  if (k !== 's' || !salt || !h) return false;
  const a = scryptSync(p, salt, 32), b = Buffer.from(h, 'base64url');
  return a.length === b.length && timingSafeEqual(a, b);
}
// Пользователи без Telegram получают отрицательный id (у Telegram id всегда положительный).
// trusted — сразу участник без подтверждения админом (вход через Google).
export async function createUser(u: { name: string; email?: string | null; google_sub?: string | null; pass_hash?: string | null; trusted?: boolean }) {
  const [row] = await sql.query(
    `insert into users (tg_id, name, email, google_sub, pass_hash, role, last_login)
     values (-nextval('user_ids'), $1, $2, $3, $4, ${u.trusted ? "case when exists (select 1 from users) then 'member' else 'admin' end" : NEW_ROLE}, now()) returning tg_id::text, role`,
    [u.name, u.email ?? null, u.google_sub ?? null, u.pass_hash ?? null]);
  return row as { tg_id: string; role: string };
}

// Создать или обновить пользователя. Первый пользователь становится админом, остальные ждут подтверждения.
export async function upsertUser(u: { id: string | number; name: string; username?: string | null; photo_url?: string | null }) {
  const [row] = await sql.query(
    `insert into users (tg_id, name, username, photo_url, role, last_login)
     values ($1, $2, $3, $4, ${NEW_ROLE}, now())
     on conflict (tg_id) do update set name = $2, username = $3, photo_url = coalesce($4, users.photo_url), last_login = now()
     returning role`,
    [String(u.id), u.name, u.username ?? null, u.photo_url ?? null],
  );
  return row.role as string;
}

export async function tgSend(chatId: string | number, text: string) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return;
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chatId, text }),
  }).catch(() => {});
}
