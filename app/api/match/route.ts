import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { hasKey, ownerOf } from '@/lib/access';
import { loadIndex, picksFor, recompute, priceOwners } from '@/lib/matchrun';
import { computeTender, type TDetails } from '@/lib/match';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

// Пересчитать сверку всех открытых тендеров (сборщик вызывает после сбора подробностей).
// Сборщик: ?owner=<id> — сверка одного пользователя, без owner — список тех, у кого есть прайсы (их пересчитывать по одному).
// Пользователь на сайте пересчитывает свою сверку целиком (?full=1) или только новое.
export async function POST(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  if (hasKey(req) && !p.get('owner')) return NextResponse.json({ owners: await priceOwners() });
  const owner = await ownerOf(req);
  if (!owner) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  return NextResponse.json(await recompute(owner, { origin: req.nextUrl.origin, full: p.get('full') === '1' }));
}

// Полная сверка одного тендера: позиции, совпадения, кандидаты, расчёт по лотам.
export async function GET(req: NextRequest) {
  const owner = await ownerOf(req);
  if (!owner) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const id = req.nextUrl.searchParams.get('id');
  const [t] = await sql.query('select id, deadline, details from tenders where id = $1', [id]);
  if (!t?.details) return NextResponse.json({ error: 'нет подробностей' }, { status: 404 });
  const idx = await loadIndex(owner);
  const picks = (await picksFor(owner, [t.id]))[t.id];
  return NextResponse.json({ result: computeTender(idx, t.details as TDetails, t.deadline, picks), settings: idx.s, catalog: idx.items.length });
}
