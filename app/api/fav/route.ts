import { NextRequest, NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { memberUser } from '@/lib/auth';

// Избранное — личное для каждого: GET — мои id, POST {id, on} — поставить/снять.
export async function GET() {
  const me = await memberUser();
  if (!me) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await ensureSchema();
  const rows = await sql.query('select tender_id from favorites where tg_id = $1 order by at desc', [me.tg_id]);
  return NextResponse.json({ ids: rows.map((r) => r.tender_id as string) });
}

export async function POST(req: NextRequest) {
  const me = await memberUser();
  if (!me) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await ensureSchema();
  const { id, on } = (await req.json()) as { id?: string; on?: boolean };
  if (!id) return NextResponse.json({ error: 'bad request' }, { status: 400 });
  if (on) await sql.query('insert into favorites (tg_id, tender_id) values ($1, $2) on conflict do nothing', [me.tg_id, id]);
  else await sql.query('delete from favorites where tg_id = $1 and tender_id = $2', [me.tg_id, id]);
  return NextResponse.json({ ok: true, on: !!on });
}
