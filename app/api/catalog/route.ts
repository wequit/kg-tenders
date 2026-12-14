import { NextRequest, NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { ownerOf } from '@/lib/access';
import { getSettings } from '@/lib/matchrun';
import { priceSom } from '@/lib/match';
import { CAT } from '@/lib/shared';

export const dynamic = 'force-dynamic';

// Поиск по каталогу прайсов: все слова запроса должны встретиться в названии или коде.
export async function GET(req: NextRequest) {
  const owner = await ownerOf(req);
  if (!owner) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await ensureSchema();
  const q = (req.nextUrl.searchParams.get('q') || '').trim();
  const words = q.split(/\s+/).filter((w) => w.length > 1).slice(0, 6);
  if (!words.length) return NextResponse.json([]);
  const where = words.map((_, i) => `(name || ' ' || coalesce(code, '')) ilike $${i + 2}`).join(' and ');
  const rows = await sql.query(
    `select key, supplier, name, code, price::float8 as price, currency, lead_days, stock from ${CAT} c where ${where} limit 40`,
    [owner, ...words.map((w) => `%${w.replace(/[%_]/g, '')}%`)]);
  const s = await getSettings(owner);
  return NextResponse.json(rows.map((r) => ({ ...r, som: priceSom(r as never, s) })).sort((a, b) => a.som - b.som));
}
