import { NextRequest, NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { memberUser } from '@/lib/auth';
import { getSettings, recompute, ensureMatched } from '@/lib/matchrun';
import { loadFit } from '@/lib/fitdata';
import { CAT } from '@/lib/shared';


export const maxDuration = 60;
export const dynamic = 'force-dynamic';

// Какие прайсы загружены.
export async function GET() {
  const me = await memberUser();
  if (!me) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await ensureSchema();
  const o = me.tg_id;
  // Свои прайсы и общие (если своего прайса этого поставщика нет) — общий помечен shared.
  const files = await sql.query(
    `select p.*, (select count(*)::int from pcatalog c where c.owner = p.owner and c.supplier = p.supplier) as in_catalog,
            (p.owner <> $1) as shared, exists (select 1 from shared_prices s where s.owner = p.owner and s.supplier = p.supplier) as is_shared
     from pprice_files p
     where p.owner = $1 or (exists (select 1 from shared_prices s where s.owner = p.owner and s.supplier = p.supplier)
       and not exists (select 1 from pprice_files o where o.owner = $1 and o.supplier = p.supplier))
     order by supplier`, [o]);
  const settings = await getSettings(o);
  const [{ n }] = await sql.query(`select count(*)::int as n from ${CAT} c`, [o]);
  // Общий прайс уже виден, а сверки у пользователя ещё нет (новый участник или первый вход после включения общего Альянса) —
  // считаем сразу, не дожидаясь сбора.
  await ensureMatched(o);
  const [m] = await sql.query(
    `select count(*)::int as tenders, count(*) filter (where items_exact > 0)::int as with_exact, max(computed_at) as at from pmatches where owner = $1`, [o]);
  const fit: Record<string, number> = {};
  for (const t of await loadFit(o)) fit[t.kind] = (fit[t.kind] || 0) + 1;
  const retail = await sql.query('select host, name, items, updated_at from retail_sources order by items desc');
  return NextResponse.json({ files, settings, catalog: n, matches: m, fit, retail });
}

type Row = { supplier: string; city: string; lead_days: number; category: string; name: string; code: string; brand: string;
  price: number; currency: string; stock: string; warranty: string };

// Загрузка прайса: позиции поставщика полностью заменяются, потом пересчитываются все тендеры.
export async function POST(req: NextRequest) {
  const me = await memberUser();
  if (!me) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await ensureSchema();
  const { supplier, file, date, rows, append = false, recompute: doRecompute = true } = (await req.json()) as {
    supplier: string; file: string; date?: string; rate?: number; rows: Row[]; append?: boolean; recompute?: boolean };
  if (!supplier || !Array.isArray(rows) || !rows.length) return NextResponse.json({ error: 'пустой прайс' }, { status: 400 });
  const seen = new Map<string, Row & { key: string }>();
  for (const r of rows) {
    if (!r.name || !(r.price > 0)) continue;
    const key = `${supplier}:${(r.code || r.name).slice(0, 200)}`;
    if (!seen.has(key)) seen.set(key, { ...r, supplier, key });
  }
  const list = [...seen.values()];
  // Удаляются только позиции этого поставщика в своих прайсах — перед загрузкой новой версии того же прайса.
  // Большой прайс приходит частями: первая заменяет старые позиции, следующие (append) добавляются.
  if (!append) await sql.query('delete from pcatalog where owner = $1 and supplier = $2', [me.tg_id, supplier]);
  for (let i = 0; i < list.length; i += 1500) {
    await sql.query(
      `insert into pcatalog (owner, key, supplier, city, lead_days, category, name, code, brand, price, currency, stock, warranty)
       select $2::bigint, key, supplier, city, lead_days, category, name, code, brand, price, currency, stock, warranty
       from jsonb_to_recordset($1::jsonb) as x(key text, supplier text, city text, lead_days int, category text, name text, code text,
         brand text, price numeric, currency text, stock text, warranty text)
       on conflict (owner, key) do nothing`, [JSON.stringify(list.slice(i, i + 1500)), me.tg_id]);
  }
  await sql.query(
    `insert into pprice_files (owner, supplier, file, rows, price_date, uploaded_by, uploaded_at) values ($6, $1, $2, $3, $4, $5, now())
     on conflict (owner, supplier) do update set file = $2, rows = $3, price_date = $4, uploaded_by = $5, uploaded_at = now()`,
    [supplier, file, list.length, date || null, me.name, me.tg_id]);
  if (append) await sql.query('update pprice_files set rows = (select count(*) from pcatalog where owner = $1 and supplier = $2) where owner = $1 and supplier = $2', [me.tg_id, supplier]);
  if (!doRecompute) return NextResponse.json({ ok: true, saved: list.length });
  // Альянс — общий для команды: его новая версия, загруженная админом, становится общей.
  if (supplier === 'Альянс' && me.role === 'admin')
    await sql.query('insert into shared_prices (supplier, owner) values ($1, $2) on conflict (supplier) do update set owner = $2', [supplier, me.tg_id]);
  // Общий прайс обновился — у остальных сверка пересчитается целиком при ближайшем сборе.
  await sql.query(
    `update pmatches set computed_at = '-infinity' where owner <> $1 and exists (select 1 from shared_prices s where s.owner = $1 and s.supplier = $2)`,
    [me.tg_id, supplier]);
  const run = await recompute(me.tg_id, { origin: req.nextUrl.origin, full: true });
  return NextResponse.json({ ok: true, saved: list.length, run });
}

// Удалить прайс поставщика.
export async function DELETE(req: NextRequest) {
  const me = await memberUser();
  if (!me) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const supplier = req.nextUrl.searchParams.get('supplier');
  await sql.query('delete from pcatalog where owner = $1 and supplier = $2', [me.tg_id, supplier]);
  await sql.query('delete from pprice_files where owner = $1 and supplier = $2', [me.tg_id, supplier]);
  return NextResponse.json({ ok: true, run: await recompute(me.tg_id, { origin: req.nextUrl.origin, full: true }) });
}

