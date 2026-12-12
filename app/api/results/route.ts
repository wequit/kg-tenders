import { NextRequest, NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { hasToken } from '@/lib/token';

export const maxDuration = 60;

type R = {
  source: string; number: string; lot: string; lot_name?: string | null; title?: string | null; org?: string | null; tender_ext?: string | null;
  winner?: string | null; limit_amt?: number | null; bid?: number | null; contract?: number | null; signed?: string | null;
};

// Итоги завершённых тендеров (победитель, цена) от сборщика collector/results.mjs. Только с INGEST_TOKEN.
// GET — с какой даты продолжать по каждому порталу и каким тендерам goszakupki ещё не хватает заказчика.
export async function GET(req: NextRequest) {
  if (!hasToken(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await ensureSchema();
  // Даты в будущем бывают опечатками портала — их не считаем.
  const last = await sql.query(`select source, max(signed) filter (where signed <= current_date)::text as d, min(signed)::text as m, count(*)::int as n
    from results group by source`);
  const need = await sql.query(
    `select distinct tender_ext from results where source = 'goszakupki' and org is null and tender_ext is not null limit 600`);
  return NextResponse.json({
    last: Object.fromEntries(last.map((r) => [r.source, { date: r.d, min: r.m, rows: r.n }])),
    need_org: need.map((r) => r.tender_ext),
  });
}

export async function POST(req: NextRequest) {
  if (!hasToken(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await ensureSchema();
  const body = (await req.json()) as { rows?: R[]; orgs?: { tender_ext: string; org: string }[]; norgs?: { source: string; number: string; org: string }[] };
  // Один лот может встретиться дважды (портал листается со сдвигом) — оставляем последний, иначе upsert падает.
  const uniq = new Map<string, R>();
  for (const r of body.rows || []) if (r.source && r.number && r.lot) uniq.set(`${r.source}|${r.number}|${r.lot}`, r);
  const rows = [...uniq.values()];
  if (rows.length) {
    const col = <K extends keyof R>(k: K) => rows.map((r) => (r[k] ?? null) as never);
    await sql.query(
      `insert into results (source, number, lot, lot_name, title, org, tender_ext, winner, limit_amt, bid, contract, signed)
       select * from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[],
                            $9::numeric[], $10::numeric[], $11::numeric[], $12::date[])
       on conflict (source, number, lot) do update set lot_name = excluded.lot_name, title = excluded.title,
         org = coalesce(excluded.org, results.org), tender_ext = coalesce(excluded.tender_ext, results.tender_ext), winner = excluded.winner,
         limit_amt = excluded.limit_amt, bid = excluded.bid, contract = excluded.contract, signed = excluded.signed`,
      [col('source'), col('number'), col('lot'), col('lot_name'), col('title'), col('org'), col('tender_ext'), col('winner'),
       col('limit_amt'), col('bid'), col('contract'), col('signed')],
    );
  }
  const orgs = (body.orgs || []).filter((o) => o.tender_ext && o.org);
  if (orgs.length) {
    await sql.query(
      `update results r set org = x.o from unnest($1::text[], $2::text[]) as x(e, o) where r.source = 'goszakupki' and r.tender_ext = x.e`,
      [orgs.map((o) => o.tender_ext), orgs.map((o) => o.org)]);
  }
  // Заказчики по номеру объявления (сборщик видит их и у закрытых тендеров в общем списке портала).
  const nmap = new Map<string, { source: string; number: string; org: string }>();
  for (const o of body.norgs || []) if (o.source && o.number && o.org) nmap.set(`${o.source}|${o.number}`, o);
  const norgs = [...nmap.values()];
  if (norgs.length) {
    await sql.query(
      `insert into tender_orgs (source, number, org) select * from unnest($1::text[], $2::text[], $3::text[])
       on conflict (source, number) do update set org = excluded.org`,
      [norgs.map((o) => o.source), norgs.map((o) => o.number), norgs.map((o) => o.org)]);
  }
  // Заказчика берём из наших тендеров, если такой тендер мы собирали.
  const filled = await sql.query(
    `with u as (
       update results r set org = t.org from tenders t
       where r.org is null and t.org is not null and (
         (r.source = 'goszakupki' and t.id = 'goszakupki:' || r.tender_ext) or
         (r.source in ('gov', 'okmot') and t.source = r.source and t.number = r.number))
       returning 1)
     select count(*)::int as n from u`);
  const filled2 = await sql.query(
    `with u as (
       update results r set org = o.org from tender_orgs o
       where r.org is null and o.source = r.source and o.number = r.number
       returning 1)
     select count(*)::int as n from u`);
  return NextResponse.json({ ok: true, saved: rows.length, orgs: orgs.length, filled: (filled[0]?.n ?? 0) + (filled2[0]?.n ?? 0) });
}
