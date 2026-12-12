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
  let db = 'нет DATABASE_URL';
  let size: unknown = null;
  if (env.DATABASE_URL) {
    try {
      await ensureSchema();
      const [r] = await sql.query('select count(*)::int as n from tenders');
      db = `ok, тендеров: ${r.n}`;
      // Сколько места занимает база (у Neon Free лимит 0,5–1 ГБ на проект).
      const [sz] = await sql.query('select pg_database_size(current_database())::bigint as b');
      const tables = await sql.query(
        `select s.relname as t, pg_total_relation_size(c.oid)::bigint as b, s.n_live_tup::bigint as rows
         from pg_class c join pg_stat_user_tables s on s.relid = c.oid order by 2 desc`);
      const mb = (b: number) => Math.round((Number(b) / 1048576) * 10) / 10;
      size = { total_mb: mb(sz.b), tables: Object.fromEntries(tables.map((x) => [x.t, { mb: mb(x.b), rows: Number(x.rows) }])) };
    } catch (e) {
      db = 'ошибка: ' + String((e as Error).message).slice(0, 200);
    }
  }
  return NextResponse.json({ env, tokenHash, db, size });
}
