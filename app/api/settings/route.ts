import { NextRequest, NextResponse } from 'next/server';
import { memberUser } from '@/lib/auth';
import { getSettings, saveSettings, recompute } from '@/lib/matchrun';
import type { Settings } from '@/lib/match';

export const maxDuration = 60;

// Курсы, наценки, расходы и налоги, порог прибыли, уведомления. После сохранения всё пересчитывается.
export async function POST(req: NextRequest) {
  const me = await memberUser();
  if (!me) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const body = (await req.json()) as Partial<Settings>;
  const s = await getSettings(me.tg_id);
  const num = (v: unknown, lo: number, hi: number) => { const n = Number(v); return isFinite(n) && n >= lo && n <= hi ? n : undefined; };
  for (const [k, v] of Object.entries(body.rates || {})) { const n = num(v, 0.01, 1000); if (n) s.rates[k] = n; }
  s.kzt = num(body.kzt, 0.01, 10) ?? s.kzt;
  s.minProfit = num(body.minProfit, 0, 1e9) ?? s.minProfit;
  s.goppDays = num(body.goppDays, 0, 30) ?? s.goppDays;
  if (Array.isArray(body.markups)) { const a = num(body.markups[0], 0, 2), b = num(body.markups[1], 0, 2); if (a != null && b != null) s.markups = [a, b]; }
  if (typeof body.notify === 'boolean') s.notify = body.notify;
  if (Array.isArray(body.companies)) s.companies = body.companies.slice(0, 10)
    .map((c) => ({ name: String(c?.name || '').slice(0, 60).trim(), sum: num(c?.sum, 0, 1e11) ?? 0 })).filter((c) => c.name);
  if (body.costs && typeof body.costs === 'object') {
    const c = body.costs as Record<string, unknown>;
    const pct = (k: keyof typeof s.costs, hi = 100) => { const n = num(c[k], 0, hi); if (n != null) (s.costs as Record<string, unknown>)[k] = n; };
    pct('delivery_pct'); pct('bank_pct'); pct('sales_pct'); pct('profit_pct'); pct('gopp_pct'); pct('contract_pct');
    pct('delivery_fix', 1e8); pct('other_fix', 1e8);
    if (typeof c.vat === 'boolean') s.costs.vat = c.vat;
  }
  await saveSettings(me.tg_id, s);
  return NextResponse.json({ ok: true, settings: s, run: await recompute(me.tg_id, { origin: req.nextUrl.origin, full: true }) });
}
export async function GET() {
  const me = await memberUser();
  if (!me) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  return NextResponse.json(await getSettings(me.tg_id));
}
