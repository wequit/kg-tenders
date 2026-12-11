import { neon } from '@neondatabase/serverless';

export const sql = neon(process.env.DATABASE_URL!);

let ready: Promise<void> | null = null;
// Таблицы создаются сами при первом обращении, чтобы не нужен был отдельный шаг.
export function ensureSchema() {
  ready ??= (async () => {
    const { SCHEMA } = await import('./schema');
    for (const stmt of SCHEMA.split(';').map((s) => s.trim()).filter(Boolean)) await sql.query(stmt);
  })();
  return ready;
}
