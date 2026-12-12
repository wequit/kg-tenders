import { NextRequest, NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { memberUser } from '@/lib/auth';
import { getSettings, saveSettings, recompute } from '@/lib/matchrun';
import { loadFit } from '@/lib/fitdata';


export const maxDuration = 60;
export const dynamic = 'force-dynamic';

// Какие прайсы загружены.
export async function GET() {
  if (!(await memberUser())) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await ensureSchema();
  const files = await sql.query(
    `select p.*, (select count(*)::int from catalog c where c.supplier = p.supplier) as in_catalog from price_files p order by supplier`);
  const settings = await getSettings();
  const [{ n }] = await sql.query('select count(*)::int as n from catalog');
  const [m] = await sql.query(
    `select count(*)::int as tenders, count(*) filter (where items_exact > 0)::int as with_exact, max(computed_at) as at from matches`);
  const fit: Record<string, number> = {};
  for (const t of await loadFit()) fit[t.kind] = (fit[t.kind] || 0) + 1;
  return NextResponse.json({ files, settings, catalog: n, matches: m, fit });
}

type Row = { supplier: string; city: string; lead_days: number; category: string; name: string; code: string; brand: string;
  price: number; currency: string; stock: string; warranty: string };

// Загрузка прайса: позиции поставщика полностью заменяются, потом пересчитываются все тендеры.
export async function POST(req: NextRequest) {
  const me = await memberUser();
  if (!me) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await ensureSchema();
  const { supplier, file, date, rate, rows } = (await req.json()) as { supplier: string; file: string; date?: string; rate?: number; rows: Row[] };
  if (!supplier || !Array.isArray(rows) || !rows.length) return NextResponse.json({ error: 'пустой прайс' }, { status: 400 });
  const seen = new Map<string, Row & { key: string }>();
  for (const r of rows) {
    if (!r.name || !(r.price > 0)) continue;
    const key = `${supplier}:${(r.code || r.name).slice(0, 200)}`;
    if (!seen.has(key)) seen.set(key, { ...r, supplier, key });
  }
  const list = [...seen.values()];
  await sql.query('delete from catalog where supplier = $1', [supplier]);
  for (let i = 0; i < list.length; i += 1500) {
    await sql.query(
      `insert into catalog (key, supplier, city, lead_days, category, name, code, brand, price, currency, stock, warranty)
       select key, supplier, city, lead_days, category, name, code, brand, price, currency, stock, warranty
       from jsonb_to_recordset($1::jsonb) as x(key text, supplier text, city text, lead_days int, category text, name text, code text,
         brand text, price numeric, currency text, stock text, warranty text)
       on conflict (key) do nothing`, [JSON.stringify(list.slice(i, i + 1500))]);
  }
  await sql.query(
    `insert into price_files (supplier, file, rows, price_date, uploaded_by, uploaded_at) values ($1, $2, $3, $4, $5, now())
     on conflict (supplier) do update set file = $2, rows = $3, price_date = $4, uploaded_by = $5, uploaded_at = now()`,
    [supplier, file, list.length, date || null, me.name]);
  // Курс из шапки прайса Альянса (USD, курс 90) — запоминаем, его можно поправить на странице.
  if (rate && rate > 1) { const s = await getSettings(); s.rates[supplier] = rate; await saveSettings(s); }
  const run = await recompute({ origin: req.nextUrl.origin });
  return NextResponse.json({ ok: true, saved: list.length, run });
}

// Удалить прайс поставщика.
export async function DELETE(req: NextRequest) {
  if (!(await memberUser())) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const supplier = req.nextUrl.searchParams.get('supplier');
  await sql.query('delete from catalog where supplier = $1', [supplier]);
  await sql.query('delete from price_files where supplier = $1', [supplier]);
  return NextResponse.json({ ok: true, run: await recompute({ origin: req.nextUrl.origin }) });
}

