import { NextRequest, NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { hasToken } from '@/lib/token';

export const maxDuration = 60;

// Сборщику: открытые тендеры без подробностей (сначала новые), потом тендеры с техникой,
// собранные до появления текстов ТЗ из файлов (details.v меньше 3).
export async function GET(req: NextRequest) {
  if (!hasToken(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await ensureSchema();
  const limit = Math.min(Number(req.nextUrl.searchParams.get('limit')) || 500, 5000);
  const rows = await sql.query(
    `select id, source, ext_id, org, title from tenders
     where source in ('gov', 'okmot', 'goszakupki') and deadline > now()
       and (details is null or (coalesce((details->>'v')::int, 0) < 3
         and exists (select 1 from unnest(okgz) c where left(c, 2) in ('30', '31', '32', '35', '38', '39', '42', '48'))))
     order by (details is null) desc, published_at desc nulls last limit $1`, [limit]);
  return NextResponse.json(rows);
}

type Item = { okgz?: string | null };
type Details = { region?: string | null; lots?: { items?: Item[]; okgz?: string | null }[] };

// Сборщик присылает подробности: лоты, товары, условия, регион.
export async function POST(req: NextRequest) {
  if (!hasToken(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await ensureSchema();
  const { items = [] } = (await req.json()) as { items: { id: string; details: Details }[] };
  for (const { id, details } of items) {
    const codes = new Set<string>();
    for (const l of details.lots || []) {
      for (const s of [l.okgz, ...(l.items || []).map((i) => i.okgz)]) {
        const m = s && s.match(/\d{8}/);
        if (m) codes.add(m[0]);
      }
    }
    await sql.query(
      `update tenders set details = $2::jsonb, details_at = now(), okgz = $3, region = coalesce(region, $4),
         brief = jsonb_build_object('lots', coalesce(jsonb_array_length($2::jsonb->'lots'), 0),
           'items', left((select string_agg(distinct coalesce(nullif(left(i->>'spec', 80), ''), split_part(i->>'okgz', ' : ', 2)), ' · ')
              from jsonb_array_elements(coalesce($2::jsonb->'lots', '[]')) l, jsonb_array_elements(coalesce(l->'items', '[]')) i), 400),
           'lot_names', left((select string_agg(l->>'name', ' · ') from jsonb_array_elements(coalesce($2::jsonb->'lots', '[]')) l), 300))
       where id = $1`,
      [id, JSON.stringify(details), [...codes], details.region ?? null],
    );
  }
  return NextResponse.json({ ok: true, saved: items.length });
}
