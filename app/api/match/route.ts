import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { memberOrKey } from '@/lib/access';
import { loadIndex, picksFor, recompute } from '@/lib/matchrun';
import { computeTender, type TDetails } from '@/lib/match';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

// Пересчитать сверку всех открытых тендеров (сборщик вызывает после сбора подробностей).
export async function POST(req: NextRequest) {
  if (!(await memberOrKey(req))) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  return NextResponse.json(await recompute({ origin: req.nextUrl.origin }));
}

// Полная сверка одного тендера: позиции, совпадения, кандидаты, расчёт по лотам.
export async function GET(req: NextRequest) {
  if (!(await memberOrKey(req))) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const id = req.nextUrl.searchParams.get('id');
  const [t] = await sql.query('select id, deadline, details from tenders where id = $1', [id]);
  if (!t?.details) return NextResponse.json({ error: 'нет подробностей' }, { status: 404 });
  const idx = await loadIndex();
  const picks = (await picksFor([t.id]))[t.id];
  return NextResponse.json({ result: computeTender(idx, t.details as TDetails, t.deadline, picks), settings: idx.s, catalog: idx.items.length });
}
