import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { sql, ensureSchema, dbUrl } from '@/lib/db';

export const dynamic = 'force-dynamic';

// Проверка настройки: какие переменные заданы (без значений) и работает ли база.
export async function GET() {
  const env = ['DATABASE_URL', 'AUTH_SECRET', 'INGEST_TOKEN', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_BOT_USERNAME'].reduce<Record<string, boolean>>(
    (a, k) => ((a[k] = !!process.env[k]), a), {});
  // Первые 6 символов хэша токена — чтобы сверить, что токен тот же, не раскрывая его.
  const tokenHash = process.env.INGEST_TOKEN ? createHash('sha256').update(process.env.INGEST_TOKEN).digest('hex').slice(0, 6) : null;
  env.DATABASE_URL = !!dbUrl();
  const dbVars = Object.keys(process.env).filter((k) => /DATABASE|POSTGRES|NEON|PG/.test(k));
  let db = 'нет DATABASE_URL';
  if (env.DATABASE_URL) {
    try {
      await ensureSchema();
      const [r] = await sql.query('select count(*)::int as n from tenders');
      db = `ok, тендеров: ${r.n}`;
    } catch (e) {
      db = 'ошибка: ' + String((e as Error).message).slice(0, 200);
    }
  }
  return NextResponse.json({ env, tokenHash, db, dbVars });
}
