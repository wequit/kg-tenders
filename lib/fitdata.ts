import { sql, ensureSchema } from './db';
import { memo } from './memo';
import { classify, type FitKind, type MatchRow } from './fit';

export type FitTender = MatchRow & {
  id: string; title: string; org: string; region: string | null; amount: number | null; deadline: string; published_at: string | null;
  source: string; status: string; assignee: string | null; has_details: boolean; has_match: boolean; kind: FitKind | 'nodata'; reason: string;
};

// Все открытые тендеры (вид «Товары» или без вида) со сверкой и причиной, почему подходят или нет.
export function loadFit(owner: string): Promise<FitTender[]> { return memo(`fit:${owner}`, 60e3, () => loadFitNow(owner)); }
async function loadFitNow(owner: string): Promise<FitTender[]> {
  await ensureSchema();
  const rows = await sql.query(
    `select t.id, t.title, t.org, t.region, t.amount::float8 as amount, t.deadline, t.published_at, t.source,
            coalesce(k.status, 'new') as status, k.assignee, (t.details is not null) as has_details, (m.tender_id is not null) as has_match,
            m.profit::float8 as profit, m.profit_est::float8 as profit_est, coalesce(m.profit_part, 0)::float8 as profit_part, m.items_total, m.items_exact, m.items_possible, m.summary, m.flags
     from tenders t left join pmatches m on m.owner = $1 and m.tender_id = t.id left join marks k on k.tender_id = t.id
     where t.deadline > now() and (t.kind is null or t.kind = 'Товары')`, [owner]);
  return rows.map((r) => {
    const t = r as FitTender;
    if (!t.has_match) return { ...t, kind: 'nodata', reason: t.has_details ? 'Ещё не сверялся' : 'Подробности ещё не собраны' };
    const c = classify(t);
    return { ...t, ...c };
  });
}
