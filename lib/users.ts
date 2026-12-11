import { sql } from './db';

// Создать или обновить пользователя. Первый пользователь становится админом, остальные ждут подтверждения.
export async function upsertUser(u: { id: string | number; name: string; username?: string | null; photo_url?: string | null }) {
  const [row] = await sql.query(
    `insert into users (tg_id, name, username, photo_url, role, last_login)
     values ($1, $2, $3, $4, case when exists (select 1 from users) then 'pending' else 'admin' end, now())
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
