import { neon } from '@neondatabase/serverless';

// Neon в Vercel может назвать переменную по-разному (DATABASE_URL, POSTGRES_URL, <ПРЕФИКС>_DATABASE_URL).
export const dbUrl = () =>
  process.env.DATABASE_URL || process.env.POSTGRES_URL ||
  Object.entries(process.env).find(([k, v]) => /(DATABASE|POSTGRES)_URL$/.test(k) && v)?.[1] || '';

export const sql = neon(dbUrl() || 'postgresql://user:pass@localhost/db');

let ready: Promise<void> | null = null;
// Таблицы создаются сами при первом обращении, чтобы не нужен был отдельный шаг.
export function ensureSchema() {
  ready ??= (async () => {
    const { SCHEMA } = await import('./schema');
    for (const stmt of SCHEMA.split(';').map((s) => s.trim()).filter(Boolean)) await sql.query(stmt);
  })();
  return ready;
}
