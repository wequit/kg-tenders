import { NextRequest, NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { upsertUser, tgSend } from '@/lib/users';
import { webhookSecret } from '@/lib/tgsecret';

// Шаг 2: человек нажал Start в боте — Telegram присылает /start <код>.
export async function POST(req: NextRequest) {
  if (req.headers.get('x-telegram-bot-api-secret-token') !== webhookSecret()) return NextResponse.json({ ok: false }, { status: 401 });
  const upd = await req.json();
  const msg = upd.message;
  if (!msg?.from || typeof msg.text !== 'string') return NextResponse.json({ ok: true });
  const site = `https://${req.headers.get('host')}`;
  const m = msg.text.match(/^\/start\s+(\S+)/);
  if (!m) {
    await tgSend(msg.chat.id, `Это бот сайта Taptym. Чтобы войти, откройте ${site} и нажмите «Войти через Telegram».`);
    return NextResponse.json({ ok: true });
  }
  await ensureSchema();
  const f = msg.from;
  const name = [f.first_name, f.last_name].filter(Boolean).join(' ') || f.username || String(f.id);
  const role = await upsertUser({ id: f.id, name, username: f.username });
  const [row] = await sql.query(
    "update login_codes set tg_id = $2 where code = $1 and tg_id is null and created_at > now() - interval '15 minutes' returning code", [m[1], String(f.id)]);
  await tgSend(msg.chat.id, !row
    ? 'Ссылка для входа устарела. Нажмите «Войти через Telegram» на сайте ещё раз.'
    : role === 'pending'
      ? `Готово, ${name}! Вернитесь на сайт. Админ команды должен подтвердить ваш доступ.`
      : `Вход подтверждён, ${name}. Вернитесь на сайт ${site}`);
  return NextResponse.json({ ok: true });
}
