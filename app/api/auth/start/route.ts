import { NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { sql, ensureSchema } from '@/lib/db';

// Шаг 1 входа через бота: выдаём одноразовый код для ссылки t.me/<бот>?start=<код>.
export async function POST() {
  await ensureSchema();
  const code = randomBytes(12).toString('base64url');
  await sql.query("delete from login_codes where created_at < now() - interval '1 hour'");
  await sql.query('insert into login_codes (code) values ($1)', [code]);
  return NextResponse.json({ code, bot: process.env.TELEGRAM_BOT_USERNAME });
}
