import { NextRequest, NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { hasToken } from '@/lib/token';
import { clearMemo } from '@/lib/memo';
import { RETAIL_OWNER, RETAIL_PREFIX } from '@/lib/shared';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

type Item = { id: string; name: string; price: number; stock?: string | null; url?: string | null; code?: string | null; category?: string | null; brand?: string | null };

// Розничные цены одного магазина от collector/retail.mjs (по ключу). Часть 0 заменяет все старые позиции магазина.
// Товары «нет в наличии» не храним: для тендера они бесполезны.
export async function POST(req: NextRequest) {
  if (!hasToken(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await ensureSchema();
  const { source, name, part = 0, last = true, items = [] } = (await req.json()) as { source: string; name: string; part?: number; last?: boolean; items: Item[] };
  if (!/^[a-z0-9.\-]+$/.test(source || '')) return NextResponse.json({ error: 'bad source' }, { status: 400 });
  const supplier = RETAIL_PREFIX + source;
  const rows = items.filter((x) => x.id && x.name && x.price > 0 && x.stock !== 'нет в наличии').map((x) => ({
    key: `r:${source}:${x.id}`, category: x.category?.slice(0, 120) || null, name: x.name.slice(0, 500), code: x.code?.slice(0, 80) || null,
    brand: x.brand?.slice(0, 80) || null, price: Math.round(x.price), stock: x.stock?.slice(0, 60) || 'в наличии', url: x.url?.slice(0, 500) || null,
  }));
  if (!part) await sql.query('delete from pcatalog where owner = $1 and supplier = $2', [RETAIL_OWNER, supplier]);
  for (let i = 0; i < rows.length; i += 1000) {
    await sql.query(
      `insert into pcatalog (owner, key, supplier, city, lead_days, category, name, code, brand, price, currency, stock, warranty, url, updated_at)
       select $2::bigint, key, $3, 'Бишкек', 1, category, name, code, brand, price, 'KGS', stock, null, url, now()
       from jsonb_to_recordset($1::jsonb) as x(key text, category text, name text, code text, brand text, price numeric, stock text, url text)
       on conflict (owner, key) do update set category = excluded.category, name = excluded.name, code = excluded.code, brand = excluded.brand,
         price = excluded.price, stock = excluded.stock, url = excluded.url, updated_at = now()`,
      [JSON.stringify(rows.slice(i, i + 1000)), RETAIL_OWNER, supplier]);
  }
  if (last) {
    await sql.query(
      `insert into retail_sources (host, name, items, updated_at) select $1, $2, count(*), now() from pcatalog where owner = $3 and supplier = $4
       on conflict (host) do update set name = excluded.name, items = excluded.items, updated_at = now()`, [source, name || source, RETAIL_OWNER, supplier]);
    clearMemo('idx:'); clearMemo('fit:');
  }
  return NextResponse.json({ source, part, saved: rows.length, skipped: items.length - rows.length });
}
