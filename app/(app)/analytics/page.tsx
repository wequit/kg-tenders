import { memo } from '@/lib/memo';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { memberUser } from '@/lib/auth';
import { loadFit } from '@/lib/fitdata';
import { FIT } from '@/lib/fit';
import { STATUSES } from '@/lib/dict';
import { fmtMoney, fmtBig } from '@/lib/fmt';
import { sql } from '@/lib/db';
import { OKGZ, SOURCES } from '@/lib/dict';

export const dynamic = 'force-dynamic';

type Bar = { label: string; value: number; title?: string; href?: string };

// Аналитика по тендерам, которые подходят под прайсы (точно или по похожим).
const PROFILE = ['30', '31', '32', '35', '39', '48'];   // оргтехника, электрика, связь, безопасность, бытовая техника, ПО

export default async function Analytics({ searchParams }: { searchParams: Promise<{ scope?: string }> }) {
  const me = await memberUser();
  if (!me) redirect('/login');
  const { scope = 'all' } = await searchParams;
  const market = await memo(`market:${scope}`, 120e3, () => marketData(scope === 'profile'));
  const [{ n: catalog }] = await sql.query('select count(*)::int as n from pcatalog where owner = $1', [me.tg_id]);
  const all = await loadFit(me.tg_id);
  const good = all.filter((t) => t.kind === 'fit' || t.kind === 'maybe');
  const pr = (t: (typeof all)[number]) => Math.max(t.profit || 0, t.profit_est || 0);
  const total = good.reduce((a, t) => a + pr(t), 0);
  const exact = all.filter((t) => t.kind === 'fit');

  const group = (key: (t: (typeof good)[number]) => string | string[] | null, val: (t: (typeof good)[number]) => number = () => 1) => {
    const m = new Map<string, number>();
    for (const t of good) { const k = key(t); for (const x of Array.isArray(k) ? k : [k || 'Не определён']) m.set(x, (m.get(x) || 0) + val(t)); }
    return [...m].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  };

  const funnel: Bar[] = [
    { label: 'Открытых на товары', value: all.length },
    { label: 'С подробностями', value: all.filter((t) => t.has_details).length },
    { label: 'Есть товары из прайсов', value: all.filter((t) => (t.items_exact || 0) + (t.items_possible || 0) > 0).length },
    { label: 'Подходят по похожим', value: good.length, href: '/fit?tab=maybe' },
    { label: 'Подходят точно', value: exact.length, href: '/fit?tab=fit' },
  ];
  const why: Bar[] = (['partial', 'over', 'few', 'none', 'empty'] as const).map((k) => ({ label: FIT[k].name, value: all.filter((t) => t.kind === k).length, title: FIT[k].hint, href: `/fit?tab=${k}` }))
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
    <>
      <div className="pg">
        <h1>Аналитика</h1>
        <div className="tabs">
          <Link className={`tab ${scope !== 'profile' ? 'on' : ''}`} href="/analytics"><b style={{ fontSize: 15 }}>Весь рынок</b><span>все открытые тендеры</span></Link>
          <Link className={`tab ${scope === 'profile' ? 'on' : ''}`} href="/analytics?scope=profile"><b style={{ fontSize: 15 }}>Наш профиль</b><span>техника, связь, безопасность, ПО</span></Link>
        </div>
        <h2 className="sec">Рынок</h2>
        <div className="tiles">
          <div className="tile"><b>{market.count.toLocaleString('ru-RU')}</b><span>открытых тендеров</span></div>
          <div className="tile"><b>{fmtBig(market.sum)}</b><span>общая сумма, сом</span></div>
          <div className="tile"><b>{market.week}</b><span>новых за 7 дней</span></div>
          <div className="tile"><b>{market.count ? fmtMoney(market.sum / market.count) : '—'}</b><span>средняя сумма, сом</span></div>
        </div>
        <div className="charts">
          <Chart title="По разделам ОКГЗ, тендеров" bars={market.okgz} />
          <Chart title="По разделам ОКГЗ, млн сом" bars={market.okgzSum} />
          <Chart title="Крупнейшие заказчики, млн сом" bars={market.orgs} />
          <Chart title="По регионам, тендеров" bars={market.regions} />
          <Chart title="По сумме тендера" bars={market.amounts} />
          <Chart title="По сроку подачи" bars={market.deadlines} />
          <Chart title="Вид закупки" bars={market.kinds} />
          <Chart title="Порталы" bars={market.sources} />
          <Cols title="Новые тендеры по дням публикации" data={market.days} />
        </div>

        <h2 className="sec">Сверка с прайсами</h2>
        {!catalog ? <div className="note-box">Прайсы не загружены, поэтому сверки нет. Загрузите их на странице <Link href="/prices">«Прайсы»</Link>, и здесь появятся подходящие тендеры, прибыль и разбивка по поставщикам.</div> : <>
        <p className="muted" style={{ margin: 0 }}>По открытым тендерам на товары. «Подходят» — лот целиком закрывается прайсами и подача с наценкой укладывается в лимит; учтены и похожие совпадения.</p>
        <div className="tiles">
          <Link className="tile" href="/fit?tab=fit"><b>{exact.length}</b><span>подходят точно</span></Link>
          <Link className="tile" href="/fit?tab=maybe"><b>{good.length - exact.length}</b><span>подходят по похожим</span></Link>
          <div className="tile"><b>{fmtMoney(total)}</b><span>возможная прибыль по ним, сом</span></div>
          <div className="tile"><b>{good.length ? fmtMoney(total / good.length) : '—'}</b><span>в среднем на тендер, сом</span></div>
        </div>
        {!good.length && <div className="note-box">Подходящих тендеров пока нет. Проверьте, загружены ли <Link href="/prices">прайсы</Link>.</div>}
        <div className="charts">
          <Chart title="От всех тендеров к подходящим" bars={funnel} />
          <Chart title="Почему остальные не подходят" bars={why} />
          <Chart title="Возможная прибыль по поставщикам, сом" bars={profitBySupplier} money />
          <Chart title="В скольких подходящих тендерах нужен поставщик" bars={suppliers} />
          <Chart title="Подходящие по прибыли" bars={byProfit} />
          <Chart title="Подходящие по сроку подачи" bars={byDeadline} />
          <Chart title="Подходящие по регионам" bars={regions} />
          <Chart title="Работа команды по подходящим" bars={team} />
          <Cols title="Новые подходящие по дням публикации" data={perDay} />
        </div>
        </>}
      </div>
    </>
  );
}

function Chart({ title, bars, money }: { title: string; bars: Bar[]; money?: boolean }) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  return (
    <section className="panel">
      <h2>{title}</h2>
      {!bars.length ? <p className="muted small" style={{ margin: 0 }}>Нет данных.</p> : (
        <div className="hbars">
          {bars.map((b) => {
            const row = (
              <>
                <span className="lbl">{b.label}</span>
                <span className="track"><span className="fill" style={{ display: 'block', width: `${(b.value / max) * 100}%` }} /></span>
                <span className="val">{money ? fmtMoney(b.value) : b.value}</span>
              </>
            );
            const tip = `${b.label}: ${money ? `${fmtMoney(b.value)} сом` : b.value}${b.title ? ` — ${b.title}` : ''}`;
            return b.href
              ? <a key={b.label} className="hbar" href={b.href} title={tip} style={{ color: 'inherit', textDecoration: 'none' }}>{row}</a>
              : <div key={b.label} className="hbar" title={tip}>{row}</div>;
          })}
        </div>
      )}
    </section>
  );
}

function Cols({ title, data }: { title: string; data: { d: string; n: number }[] }) {
  const max = Math.max(1, ...data.map((x) => x.n));
  const dm = (d: string) => `${d.slice(8)}.${d.slice(5, 7)}`;
  return (
    <section className="panel">
      <h2>{title}</h2>
      <div className="cols">
        {data.map((x) => <div key={x.d} className="col" title={`${dm(x.d)}: ${x.n}`}><i style={{ height: `${(x.n / max) * 100}%` }} /></div>)}
      </div>
      <div className="cols-x">{data.map((x, i) => <span key={x.d}>{i % 2 ? '' : dm(x.d)}</span>)}</div>
      <p className="muted small" style={{ margin: 0 }}>Всего за {data.length} дней: {data.reduce((a, x) => a + x.n, 0)}, максимум в день: {max}.</p>
    </section>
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
  const days = Array.from({ length: 14 }, (_, i) => new Date(Date.now() - (13 - i) * 864e5 + 6 * 3600e3).toISOString().slice(0, 10))
    .map((d) => ({ d, n: list.filter((r) => r.published_at && new Date(Date.parse(r.published_at) + 6 * 3600e3).toISOString().slice(0, 10) === d).length }));
  return {
    count, sum, week, days,
    okgz: top(okgz, 12), okgzSum: top(okgzSum, 12, 1e6), orgs: top(orgs, 10, 1e6), regions: top(regions, 10),
    kinds: top(kinds), sources: top(sources),
    amounts: bucket([['до 100 тыс.', -1, 1e5], ['100–500 тыс.', 1e5, 5e5], ['0,5–2 млн', 5e5, 2e6], ['2–10 млн', 2e6, 1e7], ['от 10 млн', 1e7, 1e15]], (r) => r.amount ?? -2),
    deadlines: bucket([['до 2 дней', -1, 2], ['3–5 дней', 2, 5], ['6–10 дней', 5, 10], ['больше 10 дней', 10, 1e9]], (r) => (Date.parse(r.deadline) - Date.now()) / 864e5),
  };
}
