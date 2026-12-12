import { redirect } from 'next/navigation';
import { memberUser } from '@/lib/auth';
import { loadFit } from '@/lib/fitdata';
import { FIT } from '@/lib/fit';
import { STATUSES } from '@/lib/dict';
import { fmtMoney } from '@/lib/fmt';
import Shell from '../Shell';

export const dynamic = 'force-dynamic';

type Bar = { label: string; value: number; title?: string; href?: string };

// Аналитика по тендерам, которые подходят под прайсы (точно или по похожим).
export default async function Analytics() {
  const me = await memberUser();
  if (!me) redirect('/login');
  const all = await loadFit();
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
  const why: Bar[] = (['over', 'partial', 'none', 'empty'] as const).map((k) => ({ label: FIT[k].name, value: all.filter((t) => t.kind === k).length, title: FIT[k].hint, href: `/fit?tab=${k}` }))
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
  const maxDay = Math.max(1, ...perDay.map((x) => x.n));

  return (
    <Shell user={me.name} isAdmin={me.role === 'admin'}>
      <div className="pg">
        <h1>Аналитика</h1>
        <p className="muted" style={{ margin: 0 }}>По открытым тендерам на товары. «Подходят» — лот целиком закрывается прайсами и подача +12% укладывается в лимит; учтены и похожие совпадения.</p>
        <div className="tiles">
          <a className="tile" href="/fit?tab=fit"><b>{exact.length}</b><span>подходят точно</span></a>
          <a className="tile" href="/fit?tab=maybe"><b>{good.length - exact.length}</b><span>подходят по похожим</span></a>
          <div className="tile"><b>{fmtMoney(total)}</b><span>возможная прибыль по ним, сом</span></div>
          <div className="tile"><b>{good.length ? fmtMoney(total / good.length) : '—'}</b><span>в среднем на тендер, сом</span></div>
        </div>
        {!good.length && <div className="note-box">Подходящих тендеров пока нет. Проверьте, загружены ли <a href="/prices">прайсы</a>.</div>}
        <div className="charts">
          <Chart title="От всех тендеров к подходящим" bars={funnel} />
          <Chart title="Почему остальные не подходят" bars={why} />
          <Chart title="Возможная прибыль по поставщикам, сом" bars={profitBySupplier} money />
          <Chart title="В скольких подходящих тендерах нужен поставщик" bars={suppliers} />
          <Chart title="Подходящие по прибыли" bars={byProfit} />
          <Chart title="Подходящие по сроку подачи" bars={byDeadline} />
          <Chart title="Подходящие по регионам" bars={regions} />
          <Chart title="Работа команды по подходящим" bars={team} />
          <section className="panel">
            <h2>Новые подходящие по дням публикации</h2>
            <div className="cols">
              {perDay.map((x) => <div key={x.d} className="col" title={`${x.d.slice(8)}.${x.d.slice(5, 7)}: ${x.n}`}><i style={{ height: `${(x.n / maxDay) * 100}%` }} /></div>)}
            </div>
            <div className="cols-x">{perDay.map((x, i) => <span key={x.d}>{i % 2 ? '' : `${x.d.slice(8)}.${x.d.slice(5, 7)}`}</span>)}</div>
            <p className="muted small" style={{ margin: 0 }}>Всего за 14 дней: {perDay.reduce((a, x) => a + x.n, 0)}, максимум в день: {maxDay}.</p>
          </section>
        </div>
      </div>
    </Shell>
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
