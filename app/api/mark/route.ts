import { NextRequest, NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { memberUser } from '@/lib/auth';
import { clearMemo } from '@/lib/memo';

const STATUSES = ['new', 'watch', 'take', 'submitted', 'reject'];

// Отметка тендера: статус, кто взял, комментарий.
export async function POST(req: NextRequest) {
  const me = await memberUser();
  const user = me?.name;
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await ensureSchema();
  const { id, status, assignee, note } = await req.json();
  if (!id || (status && !STATUSES.includes(status))) return NextResponse.json({ error: 'bad request' }, { status: 400 });
  const [row] = await sql.query(
    `insert into marks (tender_id, status, assignee, note, updated_by, updated_at)
     values ($1, coalesce($2, 'new'), $3, $4, $5, now())
     on conflict (tender_id) do update set
       status = coalesce($2, marks.status),
       assignee = case when $6 then $3 else marks.assignee end,
       note = case when $7 then $4 else marks.note end,
       updated_by = $5, updated_at = now()
     returning status, assignee, note, updated_by, updated_at`,
    [id, status ?? null, assignee ?? null, note ?? null, user, assignee !== undefined, note !== undefined],
  );
  clearMemo('tenders'); clearMemo('fit');
  return NextResponse.json(row);
}
