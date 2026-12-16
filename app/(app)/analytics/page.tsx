import { memo } from '@/lib/memo';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { memberUser } from '@/lib/auth';
import { loadFit } from '@/lib/fitdata';
import { FIT } from '@/lib/fit';
import { STATUSES } from '@/lib/dict';
import { fmtMoney, fmtBig } from '@/lib/fmt';
import { sql } from '@/lib/db';
import { CAT } from '@/lib/shared';
import { OKGZ, SOURCES } from '@/lib/dict';
import { BarList as Chart, Donut, Columns as Cols, type Bar } from '@/components/charts';
import { PageHead, Tile } from '@/components/ui';

export const dynamic = 'force-dynamic';


// Аналитика по тендерам, которые подходят под прайсы (точно или по похожим).
const PROFILE = ['30', '31', '32', '35', '39', '48'];   // оргтехника, электрика, связь, безопасность, бытовая техника, ПО

export default async function Analytics({ searchParams }: { searchParams: Promise<{ scope?: string }> }) {
  const me = await memberUser();
  if (!me) redirect('/login');
  const { scope = 'all' } = await searchParams;
  const market = await memo(`market:${scope}`, 120e3, () => marketData(scope === 'profile'));
  const [{ n: catalog }] = await sql.query(`select count(*)::int as n from ${CAT} c`, [me.tg_id]);
  const all = await loadFit(me.tg_id);
  const good = all.filter((t) => t.kind === 'fit' || t.kind === 'retail' || t.kind === 'maybe');
  const pr = (t: (typeof all)[number]) => Math.max(t.profit || 0, t.profit_est || 0);
  const total = good.reduce((a, t) => a + pr(t), 0);
  const exact = all.filter((t) => t.kind === 'fit');

  const group = (key: (t: (typeof good)[number]) => string | string[] | null, val: (t: (typeof good)[number]) => number = () => 1) => {
    const m = new Map<string, number>();
    for (const t of good) { const k = key(t); for (const x of Array.isArray(k) ? k : [k || 'Не определён']) m.set(x, (m.get(x) || 0) + val(t)); }
    return [...m].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  };

  const funnel: Bar[] = [
    { label: 'Открытых на товары', value: all.filter((t) => t.goods).length },
    { label: 'С подробностями', value: all.filter((t) => t.goods && t.has_details).length },
    { label: 'Есть товары из прайсов', value: all.filter((t) => (t.items_exact || 0) + (t.items_possible || 0) > 0).length },
    { label: 'Подходят по похожим', value: good.length, href: '/fit?tab=maybe' },
    { label: 'Подходят точно', value: exact.length, href: '/fit?tab=fit' },
  ];
  const why: Bar[] = (['partial', 'look', 'over', 'few', 'none', 'empty'] as const).map((k) => ({ label: FIT[k].name, value: all.filter((t) => t.kind === k).length, title: FIT[k].hint, href: `/fit?tab=${k}` }))
    .concat([{ label: 'Нет данных', value: all.filter((t) => t.kind === 'nodata').length, title: 'Подробности ещё не собраны', href: '/fit?tab=nodata' }]);
  const suppliers = group((t) => [...new Set((t.summary || []).filter((l) => l.profit > 0 || l.profit_est > 0).flatMap((l) => l.suppliers))]);
  const profitBySupplier = (() => {
    const m = new Map<string, number>();
    for (const t of good) for (const l of t.summary || []) {
      const p = Math.max(l.profit, l.profit_est);
      if (p > 0 && l.suppliers.length) for (const s of l.suppliers) m.set(s, (m.get(s) || 0) + p / l.suppliers.length);
    }
    return [...m].map(([label, value]) => ({ label, value: Math.round(value) })).sort((a, b) => b.value - a.value);
  })();
  const regions = group((t) => t.region).slice(0, 10);
  const buckets: [string, number, number][] = [['до 2 дней', 0, 2], ['3–5 дней', 2, 5], ['6–10 дней', 5, 10], ['больше 10 дней', 10, 1e9]];
  const byDeadline = buckets.map(([label, a, b]) => {
    const d = good.filter((t) => { const x = (Date.parse(t.deadline) - Date.now()) / 864e5; return x > a && x <= b; });
    return { label, value: d.length, title: `прибыль ≈${fmtMoney(d.reduce((s, t) => s + pr(t), 0))} сом` };
  });
  const profitBuckets: [string, number, number][] = [['до 40 тыс.', 0, 40000], ['40–100 тыс.', 40000, 100000], ['100–300 тыс.', 100000, 300000], ['от 300 тыс.', 300000, 1e15]];
  const byProfit = profitBuckets.map(([label, a, b]) => ({ label, value: good.filter((t) => pr(t) > a && pr(t) <= b).length }));
  const team = group((t) => STATUSES[t.status]?.name || t.status);

  // Подходящие по дню публикации за 14 дней.
  const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(Date.now() - (13 - i) * 864e5 + 6 * 3600e3); return d.toISOString().slice(0, 10); });
  const perDay = days.map((d) => ({ d, n: good.filter((t) => t.published_at && new Date(Date.parse(t.published_at) + 6 * 3600e3).toISOString().slice(0, 10) === d).length }));

  return (
    <div className="pg">
      <PageHead title="Аналитика" sub={scope === 'profile' ? 'Только наш профиль: оргтехника, электрика, связь, безопасность, бытовая техника, ПО.' : 'Все открытые тендеры на четырёх порталах.'}>
        <div className="seg wide" role="tablist">
          <Link className={scope !== 'profile' ? 'on' : ''} href="/analytics">Весь рынок</Link>
          <Link className={scope === 'profile' ? 'on' : ''} href="/analytics?scope=profile">Наш профиль</Link>
        </div>
      </PageHead>
      <div className="kpis">
        <Tile value={market.count.toLocaleString('ru-RU')} label="открытых тендеров" hint={`${market.week} новых за 7 дней`} />
        <Tile value={fmtBig(market.sum)} label="общая сумма, сом" />
        <Tile value={market.count ? fmtBig(market.sum / market.count) : '—'} label="средний тендер, сом" />
        <Tile value={market.count ? fmtBig(market.median) : '—'} label="медиана, сом" hint="половина тендеров дешевле" />
      </div>
      <div className="charts">
        <Cols className="wide" title="Новые тендеры по дням публикации" data={market.days} />
        <Donut title="Порталы" parts={market.sources} center="тендеров" />
        <Donut title="Вид закупки" parts={market.kinds} center="тендеров" />
        <Chart title="Разделы ОКГЗ, тендеров" bars={market.okgz} />
        <Chart title="Разделы ОКГЗ, млн сом" bars={market.okgzSum} unit="млн" />
        <Chart title="Крупнейшие заказчики, млн сом" bars={market.orgs} unit="млн" share={false} />
        <Chart title="Регионы" bars={market.regions} />
        <Chart title="Сумма тендера" bars={market.amounts} />
        <Chart title="Сколько дней до подачи" bars={market.deadlines} />
      </div>

      <h2 className="sec">Сверка с моими прайсами</h2>
      {!catalog ? <div className="note-box">Прайсы не загружены, поэтому сверки нет. Загрузите их на странице <Link href="/prices">«Прайсы»</Link>, и здесь появятся подходящие тендеры, прибыль и разбивка по поставщикам.</div> : <>
      <div className="kpis">
        <Tile href="/fit?tab=fit" value={exact.length} label="подходят точно" />
        <Tile href="/fit?tab=maybe" value={good.length - exact.length} label="подходят по похожим" />
        <Tile value={fmtBig(total)} label="возможная прибыль, сом" hint="по всем подходящим" />
        <Tile value={good.length ? fmtMoney(total / good.length) : '—'} label="в среднем на тендер, сом" />
      </div>
      {!good.length && <div className="note-box">Подходящих тендеров пока нет. Проверьте, загружены ли <Link href="/prices">прайсы</Link>.</div>}
      <div className="charts">
        <Chart title="От всех тендеров к подходящим" bars={funnel} share={false} />
        <Chart title="Почему остальные не подходят" bars={why} />
        <Chart title="Прибыль по поставщикам, сом" bars={profitBySupplier} money />
        <Chart title="В скольких подходящих нужен поставщик" bars={suppliers} share={false} />
        <Chart title="Подходящие по прибыли" bars={byProfit} />
        <Chart title="Подходящие по сроку подачи" bars={byDeadline} />
        <Chart title="Подходящие по регионам" bars={regions} />
        <Chart title="Работа команды по подходящим" bars={team} />
        <Cols className="wide" title="Новые подходящие по дням публикации" data={perDay} />
      </div>
      </>}
    </div>
  );
}

// Общая картина рынка: не зависит от прайсов, видна всем.
async function marketData(profile: boolean) {
  const rows = await sql.query(
    `select t.org, t.region, t.kind, t.source, t.amount::float8 as amount, t.deadline, t.published_at, t.okgz
     from tenders t where t.deadline > now()`);
  const list = profile ? rows.filter((r) => (r.okgz || []).some((c: string) => PROFILE.includes(c.slice(0, 2)))) : rows;
  const count = list.length;
  const sum = list.reduce((a, r) => a + (r.amount || 0), 0);
  const am = list.map((r) => r.amount || 0).filter((x) => x > 0).sort((a, b) => a - b);
  const median = am.length ? am[Math.floor(am.length / 2)] : 0;
  const week = list.filter((r) => r.published_at && Date.parse(r.published_at) > Date.now() - 7 * 864e5).length;
  const top = (m: Map<string, number>, n = 10, scale = 1) =>
    [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([label, v]) => ({ label, value: Math.round((v / scale) * 10) / 10 }));
  const add = (m: Map<string, number>, k: string, v = 1) => m.set(k, (m.get(k) || 0) + v);
  const okgz = new Map<string, number>(), okgzSum = new Map<string, number>(), orgs = new Map<string, number>(), regions = new Map<string, number>(),
    kinds = new Map<string, number>(), sources = new Map<string, number>();
  for (const r of list) {
    for (const c of new Set((r.okgz || []).map((x: string) => x.slice(0, 2))) as Set<string>) {
      const name = `${c} · ${OKGZ[c] || 'раздел ' + c}`; add(okgz, name); add(okgzSum, name, r.amount || 0);
    }
    if (r.org) add(orgs, r.org.replace(/^(учреждение|государственное учреждение|муниципальное учреждение)\s*/i, '').replace(/["«»]/g, '').slice(0, 60), r.amount || 0);
    add(regions, r.region || 'Не определён');
    add(kinds, r.kind || 'Не указан');
    add(sources, SOURCES[r.source]?.name || r.source);
  }
  const bucket = (defs: [string, number, number][], f: (r: (typeof list)[number]) => number) =>
    defs.map(([label, a, b]) => ({ label, value: list.filter((r) => { const x = f(r); return x > a && x <= b; }).length }));
  const days = Array.from({ length: 30 }, (_, i) => new Date(Date.now() - (29 - i) * 864e5 + 6 * 3600e3).toISOString().slice(0, 10))
    .map((d) => ({ d, n: list.filter((r) => r.published_at && new Date(Date.parse(r.published_at) + 6 * 3600e3).toISOString().slice(0, 10) === d).length }));
  return {
    count, sum, median, week, days,
    okgz: top(okgz, 12), okgzSum: top(okgzSum, 12, 1e6), orgs: top(orgs, 10, 1e6), regions: top(regions, 10),
    kinds: top(kinds), sources: top(sources),
    amounts: bucket([['до 100 тыс.', -1, 1e5], ['100–500 тыс.', 1e5, 5e5], ['0,5–2 млн', 5e5, 2e6], ['2–10 млн', 2e6, 1e7], ['от 10 млн', 1e7, 1e15]], (r) => r.amount ?? -2),
    deadlines: bucket([['до 2 дней', -1, 2], ['3–5 дней', 2, 5], ['6–10 дней', 5, 10], ['больше 10 дней', 10, 1e9]], (r) => (Date.parse(r.deadline) - Date.now()) / 864e5),
  };
}
