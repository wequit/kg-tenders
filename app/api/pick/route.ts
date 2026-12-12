import { NextRequest, NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { memberUser } from '@/lib/auth';
import { loadIndex, picksFor, recompute } from '@/lib/matchrun';
import { computeTender, type TDetails } from '@/lib/match';

export const maxDuration = 30;

// Ручной выбор: какая позиция прайса закрывает товар лота. key = null — сбросить, 'none' — «нет у поставщиков».
export async function POST(req: NextRequest) {
  const me = await memberUser();
  if (!me) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await ensureSchema();
  const { id, lot, item, key } = (await req.json()) as { id: string; lot: number; item: number; key: string | null };
  if (!id || !Number.isInteger(lot) || !Number.isInteger(item)) return NextResponse.json({ error: 'bad request' }, { status: 400 });
  if (key) {
    await sql.query(
      `insert into ppicks (owner, tender_id, lot, item, catalog_key, by_user, at) values ($6, $1, $2, $3, $4, $5, now())
       on conflict (owner, tender_id, lot, item) do update set catalog_key = $4, by_user = $5, at = now()`, [id, lot, item, key, me.name, me.tg_id]);
  } else await sql.query('delete from ppicks where owner = $4 and tender_id = $1 and lot = $2 and item = $3', [id, lot, item, me.tg_id]);
  await recompute(me.tg_id, { ids: [id] });
  const [t] = await sql.query('select id, deadline, details from tenders where id = $1', [id]);
  const idx = await loadIndex(me.tg_id);
  return NextResponse.json({ result: computeTender(idx, t.details as TDetails, t.deadline, (await picksFor(me.tg_id, [id]))[id]) });
}
