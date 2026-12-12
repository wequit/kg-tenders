import { NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { memberUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

// Все открытые тендеры с краткой сводкой подробностей и отметками команды.
export async function GET() {
  if (!(await memberUser())) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await ensureSchema();
  const tenders = await sql.query(
    `select t.id, t.source, t.number, t.title, t.org, t.kind, t.method, t.category, t.region, t.amount::float8 as amount,
            t.published_at, t.deadline, t.url, t.first_seen, t.okgz,
            (t.details is not null) as has_details,
            coalesce(jsonb_array_length(t.details->'lots'), 0) as lots,
            (select string_agg(distinct coalesce(nullif(left(i->>'spec', 80), ''), split_part(i->>'okgz', ' : ', 2)), ' · ')
               from jsonb_array_elements(coalesce(t.details->'lots', '[]')) l,
                    jsonb_array_elements(coalesce(l->'items', '[]')) i) as items,
            (select string_agg(l->>'name', ' · ') from jsonb_array_elements(coalesce(t.details->'lots', '[]')) l) as lot_names,
            coalesce(m.status, 'new') as status, m.assignee, m.note, m.updated_by, m.updated_at,
            (select count(*)::int from comments c where c.tender_id = t.id) as comments,
            x.profit::float8 as profit, x.profit_est::float8 as profit_est, coalesce(x.profit_part, 0)::float8 as profit_part, x.cost::float8 as cost,
            x.items_total, x.items_exact, x.items_possible, x.flags
     from tenders t left join marks m on m.tender_id = t.id left join matches x on x.tender_id = t.id
     where t.deadline > now() - interval '1 day'
     order by t.published_at desc nulls last`,
  );
  // Последний результат по каждому порталу.
  const runs = await sql.query('select at, report from runs order by id desc limit 50');
  const sources: Record<string, { at: string; open?: number; error?: string }> = {};
  for (const r of runs) for (const [k, v] of Object.entries(r.report || {})) sources[k] ??= { at: r.at, ...(v as object) };
  const [st] = await sql.query("select v from settings where k = 'match'");
  return NextResponse.json({ tenders, sources, minProfit: st?.v?.minProfit ?? 40000 });
}
