import { NextRequest, NextResponse } from 'next/server';

// Проверка доступности порталов с серверов Vercel (регион задаётся ниже).
export const preferredRegion = ['fra1'];
export const maxDuration = 60;

const URLS = [
  'https://zakupki.okmot.kg/popp/view/order/list.xhtml',
  'https://goszakupki.okmot.kg/api/public_tender/published?first=0&rows=5',
  'https://zakupki.gov.kg/popp/view/order/list.xhtml',
];

export async function GET(req: NextRequest) {
  if (req.nextUrl.searchParams.get('token') !== process.env.INGEST_TOKEN) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const out: Record<string, string> = { region: process.env.VERCEL_REGION || '?' };
  await Promise.all(URLS.map(async (u) => {
    const t0 = Date.now();
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(20000), headers: { 'User-Agent': 'Mozilla/5.0' } });
      out[u] = `${r.status} за ${Date.now() - t0} мс, ${(await r.text()).length} байт`;
    } catch (e) {
      out[u] = `ошибка за ${Date.now() - t0} мс: ${String((e as Error).cause ?? (e as Error).message).slice(0, 150)}`;
    }
  }));
  return NextResponse.json(out);
}
