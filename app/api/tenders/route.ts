import { NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { viewerUser } from '@/lib/auth';
import { memo } from '@/lib/memo';

export const dynamic = 'force-dynamic';

// Все открытые тендеры с краткой сводкой подробностей и отметками команды.
// Список берёт готовую выжимку tenders.brief, а не разбирает тяжёлые подробности (в них теперь и тексты ТЗ).
export async function GET() {
  const t0 = Date.now();
  const me = await viewerUser();
  if (!me) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const guest = me.role === 'guest';
  await ensureSchema();
  const t1 = Date.now();
  // 20 секунд держим готовый список в памяти: переходы туда-обратно не дёргают базу.
  const [tenders, runs, [st]] = await memo(`tenders:${me.tg_id}`, 20e3, () => Promise.all([sql.query(
    `select t.id, t.source, t.number, t.title, t.org, t.kind, t.method, t.category, t.region, t.amount::float8 as amount,
            t.published_at, t.deadline, t.first_seen,
            array(select distinct left(c, 2) from unnest(t.okgz) c) as okgz,
            (t.details is not null) as has_details,
            coalesce((t.brief->>'lots')::int, 0) as lots, left(coalesce(nullif(t.brief->>'items', ''), t.brief->>'lot_names'), 220) as items,
            coalesce(m.status, 'new') as status, m.assignee, m.updated_by,
            coalesce(c.n, 0) as comments,
            x.profit::float8 as profit, x.profit_est::float8 as profit_est, coalesce(x.profit_part, 0)::float8 as profit_part, x.cost::float8 as cost,
            x.items_total, x.items_exact, x.items_possible,
            case when x.flags is null then null else jsonb_strip_nulls(jsonb_build_object('gopp', x.flags->'gopp', 'gopp_urgent', x.flags->'gopp_urgent',
              'workdays', x.flags->'workdays', 'sample', x.flags->'sample', 'slow_supplier', x.flags->'slow_supplier',
              'experience', case when x.flags->>'experience' is not null then 'требуется опыт' end, 'exp_need', x.flags->'exp_need', 'exp_ok', x.flags->'exp_ok',
              'gopp_today', x.flags->'gopp_today')) end as flags
     from tenders t left join marks m on m.tender_id = t.id left join pmatches x on x.owner = $1 and x.tender_id = t.id
       left join (select tender_id, count(*)::int as n from comments group by tender_id) c on c.tender_id = t.id
     where t.deadline > now() - interval '1 day'
     order by t.published_at desc nulls last`, [me.tg_id]),
    // Последний результат по каждому порталу.
    sql.query('select at, report from runs order by id desc limit 50'),
    sql.query('select v from settings where k = $1', [`match:${me.tg_id}`]),
  ]));
  const t2 = Date.now();
  const sources: Record<string, { at: string; open?: number; error?: string }> = {};
  for (const r of runs) for (const [k, v] of Object.entries(r.report || {})) sources[k] ??= { at: r.at, ...(v as object) };
  // Столбцами, а не объектами: имена полей не повторяются в каждой из ~2500 строк (ответ почти вдвое меньше).
  // Гостю не отдаём сверку с прайсами (себестоимость, прибыль, флаги) и отметки команды.
  const HIDE = new Set(['profit', 'profit_est', 'profit_part', 'cost', 'items_total', 'items_exact', 'items_possible', 'flags', 'assignee', 'updated_by', 'comments']);
  const cols = tenders.length ? Object.keys(tenders[0]).filter((c) => !guest || !HIDE.has(c)) : [];
  const rows = tenders.map((t) => cols.map((c) => (guest && c === 'status' ? 'new' : t[c])));
  return NextResponse.json({ cols, rows, sources: guest ? {} : sources, minProfit: st?.v?.minProfit ?? 40000 },
    { headers: { 'Server-Timing': `auth;dur=${t1 - t0}, db;dur=${t2 - t1}` } });
}
