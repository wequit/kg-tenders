import { neon } from '@neondatabase/serverless';

// Neon в Vercel может назвать переменную по-разному (DATABASE_URL, POSTGRES_URL, <ПРЕФИКС>_DATABASE_URL).
export const dbUrl = () =>
  process.env.DATABASE_URL || process.env.POSTGRES_URL ||
  Object.entries(process.env).find(([k, v]) => /(DATABASE|POSTGRES)_URL$/.test(k) && v)?.[1] || '';

export const sql = neon(dbUrl() || 'postgresql://user:pass@localhost/db');

let ready: Promise<void> | null = null;
// Таблицы создаются сами при первом обращении, чтобы не нужен был отдельный шаг.
// Чтобы не гонять ~30 запросов на каждом холодном старте, в settings хранится отпечаток схемы:
// совпал — ничего не делаем (1 запрос), нет — выполняем всю схему и запоминаем отпечаток.
export function ensureSchema() {
  ready ??= (async () => {
    const { SCHEMA } = await import('./schema');
    let h = 0;
    for (let i = 0; i < SCHEMA.length; i++) h = (Math.imul(h, 31) + SCHEMA.charCodeAt(i)) | 0;
    const mark = `v${h}`;
    try {
      const [row] = await sql.query("select v from settings where k = 'schema'");
      if (row?.v === mark) return;
    } catch { /* таблицы settings ещё нет */ }
    for (const stmt of SCHEMA.split(';').map((s) => s.trim()).filter(Boolean)) await sql.query(stmt);
    await sql.query("insert into settings (k, v) values ('schema', to_jsonb($1::text)) on conflict (k) do update set v = excluded.v", [mark]);
  })().catch((e) => { ready = null; throw e; });
  return ready;
}
