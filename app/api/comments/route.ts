import { NextRequest, NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { memberUser } from '@/lib/auth';

// Комментарий команды к тендеру.
export async function POST(req: NextRequest) {
  const me = await memberUser();
  if (!me) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await ensureSchema();
  const { id, text } = await req.json();
  const t = String(text || '').trim().slice(0, 4000);
  if (!id || !t) return NextResponse.json({ error: 'bad request' }, { status: 400 });
  const [row] = await sql.query('insert into comments (tender_id, author, text) values ($1, $2, $3) returning id, author, text, created_at', [id, me.name, t]);
  return NextResponse.json(row);
}
