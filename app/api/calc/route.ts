import { NextRequest, NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { memberUser } from '@/lib/auth';

// Расчёт в калькуляторе лота (цена подачи, доп. расходы, налог) — у каждого свой, сохраняется при изменении.
export async function POST(req: NextRequest) {
  const me = await memberUser();
  if (!me) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await ensureSchema();
  const { id, k, data } = (await req.json()) as { id: string; k: string; data: Record<string, unknown> | null };
  if (!id || !k || String(k).length > 20) return NextResponse.json({ error: 'bad request' }, { status: 400 });
  if (!data) {
    await sql.query('delete from calc_state where owner = $1 and tender_id = $2 and k = $3', [me.tg_id, id, k]);
    return NextResponse.json({ ok: true });
  }
  const n = (v: unknown) => { const x = Number(v); return isFinite(x) && x >= 0 && x < 1e11 ? x : 0; };
  const clean = { bid: n(data.bid), extra_fix: n(data.extra_fix), tax_pct: Math.min(100, n(data.tax_pct)) };
  await sql.query(
    `insert into calc_state (owner, tender_id, k, data, at) values ($1, $2, $3, $4, now())
     on conflict (owner, tender_id, k) do update set data = $4, at = now()`, [me.tg_id, id, k, JSON.stringify(clean)]);
  return NextResponse.json({ ok: true });
}
