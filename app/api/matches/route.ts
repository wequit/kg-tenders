import { NextRequest, NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { ownerOf } from '@/lib/access';
import { loadIndex, picksFor } from '@/lib/matchrun';
import { computeTender, type TDetails } from '@/lib/match';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

// Готовые совпадения одним запросом — для Claude и выгрузок.
// /api/matches?key=INGEST_TOKEN&min_profit=40000&est=1&limit=50&days=1
//   min_profit — порог прибыли (по умолчанию из настроек), est=0 — только точные/выбранные совпадения,
//   days — минимум дней до подачи, all=1 — и отклонённые командой.
export async function GET(req: NextRequest) {
  const owner = await ownerOf(req);
  if (!owner) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await ensureSchema();
  const p = req.nextUrl.searchParams;
  const idx = await loadIndex(owner);
  const s = idx.s;
  const min = p.has('min_profit') ? Number(p.get('min_profit')) : s.minProfit;
  const est = p.get('est') !== '0';
  const limit = Math.min(Number(p.get('limit')) || 50, 300);
  const days = Number(p.get('days') ?? 0) || 0;
  const rows = await sql.query(
    `select t.id, t.source, t.number, t.title, t.org, t.region, t.amount::float8 as amount, t.deadline, t.url, t.details,
            coalesce(k.status, 'new') as status, k.assignee
     from pmatches m join tenders t on t.id = m.tender_id left join marks k on k.tender_id = t.id
     where m.owner = $4 and t.deadline > now() + make_interval(days => $2) and ${est ? 'greatest(m.profit, m.profit_est, coalesce(m.profit_part, 0))' : 'm.profit'} >= $1
       ${p.get('all') === '1' ? '' : "and coalesce(k.status, 'new') <> 'reject'"}
     order by ${est ? 'greatest(m.profit, m.profit_est, coalesce(m.profit_part, 0))' : 'm.profit'} desc limit $3`, [min, days, limit, owner]);
  const picks = await picksFor(owner, rows.map((r) => r.id));
  const site = req.nextUrl.origin;
  const tenders = rows.map((t) => {
    const r = computeTender(idx, t.details as TDetails, t.deadline, picks[t.id]);
    return {
      id: t.id, link: `${site}/t/${encodeURIComponent(t.id)}`, portal: t.url, source: t.source, number: t.number, title: t.title, org: t.org,
      region: t.region, amount: t.amount, deadline: t.deadline, status: t.status, assignee: t.assignee,
      profit: r.profit, profit_est: r.profit_est, profit_part: r.profit_part, cost: r.cost, items: `${r.items_exact}/${r.items_total} точно, ${r.items_possible} похожих`,
      flags: r.flags,
      lots: r.lots.map((l) => ({
        lot: l.number || l.lot + 1, name: l.name, limit: l.limit, period: l.period, cost: l.cost, cost_est: l.cost_est,
        profit: l.profit, profit_est: l.profit_est, bids: l.bids, suppliers: l.suppliers,
        covered: l.covered, part_cost: l.part_cost, part_profit: l.part_profit, rest_est: l.rest_est, rest_budget: l.rest_budget, rest_items: l.rest_items,
        items: l.items.map((i) => ({
          text: i.text.slice(0, 200), qty: i.qty, unit: i.unit, limit: i.limit, status: i.status, equiv: i.equiv, from_file: i.from_file,
          chosen: i.chosen && { supplier: i.chosen.supplier, name: i.chosen.name, som: i.chosen.som, why: i.chosen.why },
          top: i.chosen ? undefined : i.cands.slice(0, 5).map((c) => ({ supplier: c.supplier, name: c.name, som: c.som, why: c.why, ...(c.hint ? { hint: true } : {}), ...(c.partial ? { partial: true } : {}) })),
        })),
      })),
    };
  });
  return NextResponse.json({
    settings: { min_profit: min, markups: s.markups, rates: s.rates, est }, catalog: idx.items.length, count: tenders.length,
    note: 'profit — прибыль при наценке 12% по точным/выбранным совпадениям; profit_est — с учётом похожих (проверять); profit_part — прибыль на закрытых позициях, если лот закрыт частично (остальное докупить на стороне, rest_est/rest_budget). flags.gopp_urgent — ГОПП деньгами и меньше 2 раб. дней.',
    tenders,
  });
}
