import { NextRequest, NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';

export const maxDuration = 60;

type T = {
  source: string; ext_id: string; number?: string; title?: string; org?: string; kind?: string; method?: string;
  category?: string; region?: string; amount?: number | null; published_at?: string | null; deadline?: string | null; url?: string;
};

// Разрешаем отправку из браузера с порталов (сбор okmot с ПК). Защита — токен.
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' };
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

// Принимает тендеры от сборщика. Доступ только с INGEST_TOKEN.
export async function POST(req: NextRequest) {
  const res = await handle(req);
  Object.entries(CORS).forEach(([k, v]) => res.headers.set(k, v));
  return res;
}

async function handle(req: NextRequest) {
  if (!process.env.INGEST_TOKEN || req.headers.get('authorization') !== `Bearer ${process.env.INGEST_TOKEN}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  await ensureSchema();
  const { tenders = [], report } = (await req.json()) as { tenders: T[]; report?: unknown };
  const rows = tenders.filter((t) => t.source && t.ext_id);
  if (rows.length) {
    const col = <K extends keyof T>(k: K) => rows.map((t) => (t[k] ?? null) as never);
    await sql.query(
      `insert into tenders (id, source, ext_id, number, title, org, kind, method, category, region, amount, published_at, deadline, url)
       select s || ':' || e, s, e, n, ti, o, k, m, c, r, a, p, d, u
       from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[],
                   $10::numeric[], $11::timestamptz[], $12::timestamptz[], $13::text[])
         as x(s, e, n, ti, o, k, m, c, r, a, p, d, u)
       on conflict (id) do update set number = excluded.number, title = excluded.title, org = excluded.org, kind = excluded.kind,
         method = excluded.method, category = excluded.category, region = excluded.region, amount = excluded.amount,
         published_at = excluded.published_at, deadline = excluded.deadline, url = excluded.url, last_seen = now()`,
      [col('source'), col('ext_id'), col('number'), col('title'), col('org'), col('kind'), col('method'), col('category'),
       col('region'), col('amount'), col('published_at'), col('deadline'), col('url')],
    );
  }
  if (report) await sql.query('insert into runs (report) values ($1)', [JSON.stringify(report)]);
  return NextResponse.json({ ok: true, saved: rows.length });
}
