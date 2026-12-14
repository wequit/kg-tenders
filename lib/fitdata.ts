import { sql, ensureSchema } from './db';
import { memo } from './memo';
import { ensureMatched } from './matchrun';
import { classify, lookReason, TECH_SQL, NOT_TECH_SQL, LOOK_OKGZ_SQL, type FitKind, type LookWhy, type MatchRow } from './fit';

export type FitTender = MatchRow & {
  id: string; title: string; org: string; region: string | null; amount: number | null; deadline: string; published_at: string | null;
  source: string; status: string; assignee: string | null; has_details: boolean; has_match: boolean; kind: FitKind | 'nodata'; reason: string;
  goods: boolean; tech: boolean; why?: LookWhy; has_tz: boolean; has_pdf: boolean;
  base_kind: FitKind | 'nodata';   // во что сверка определила тендер до вкладки «Возможно подходит»
};

// Все открытые тендеры (вид «Товары» или без вида, плюс работы и услуги с техникой в названии) со сверкой и причиной, почему подходят или нет.
export function loadFit(owner: string): Promise<FitTender[]> { return memo(`fit:${owner}`, 60e3, () => loadFitNow(owner)); }
async function loadFitNow(owner: string): Promise<FitTender[]> {
  await ensureSchema();
  await ensureMatched(owner);
  const rows = await sql.query(
    `select t.id, t.title, t.org, t.region, t.amount::float8 as amount, t.deadline, t.published_at, t.source,
            coalesce(k.status, 'new') as status, k.assignee, (t.details is not null) as has_details, (m.tender_id is not null) as has_match,
            m.profit::float8 as profit, m.profit_est::float8 as profit_est, coalesce(m.profit_part, 0)::float8 as profit_part, m.items_total, m.items_exact, m.items_possible, m.summary, m.flags,
            (t.kind is null or t.kind = 'Товары') as goods,
            (not coalesce(t.title ~* $4, false)) and (t.title ~* $2 or coalesce(t.brief->>'lot_names', '') ~* $2 or coalesce(t.brief->>'items', '') ~* $2
              or exists (select 1 from unnest(t.okgz) c where regexp_replace(c, '\\D', '', 'g') ~ $3)) as tech,
            coalesce(t.details::text ~ '"tz": "[^"]', false) as has_tz, coalesce(t.details::text ~* '\\.pdf"', false) as has_pdf
     from tenders t left join pmatches m on m.owner = $1 and m.tender_id = t.id left join marks k on k.tender_id = t.id
     where t.deadline > now() and (t.kind is null or t.kind = 'Товары' or t.title ~* $2)`, [owner, TECH_SQL, LOOK_OKGZ_SQL, NOT_TECH_SQL]);
  return rows.map((r) => {
    const t = r as FitTender;
    const c: { kind: FitKind | 'nodata'; reason: string } = !t.has_match
      ? { kind: 'nodata', reason: t.has_details ? 'Ещё не сверялся' : 'Подробности ещё не собраны' } : classify(t);
    const look = lookReason(c.kind, c.reason, t, t);
    return { ...t, base_kind: c.kind, ...(look ? { kind: 'look' as const, ...look } : c) };
  }).filter((t) => t.goods || t.kind === 'look');
}
