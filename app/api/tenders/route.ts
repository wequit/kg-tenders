import { NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { currentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

// Все открытые тендеры (срок подачи ещё не прошёл) вместе с отметками команды.
export async function GET() {
  if (!(await currentUser())) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await ensureSchema();
  const tenders = await sql.query(
    `select t.id, t.source, t.number, t.title, t.org, t.kind, t.method, t.category, t.region, t.amount::float8 as amount,
            t.published_at, t.deadline, t.url, t.first_seen,
            coalesce(m.status, 'new') as status, m.assignee, m.note, m.updated_by, m.updated_at
     from tenders t left join marks m on m.tender_id = t.id
     where t.deadline > now() - interval '1 day'
     order by t.published_at desc nulls last`,
  );
  const [run] = await sql.query('select at, report from runs order by id desc limit 1');
  return NextResponse.json({ tenders, lastRun: run ?? null });
}
