import Link from 'next/link';
import { fmtMoney } from '@/lib/fmt';

// Общие графики сайта. Вид — классы .chart/.brow/.donut/.vcols в globals.css (раздел «Графики»).
// Столбики — один цвет (акцент), доли — проверенная палитра категорий в постоянном порядке.

export type Bar = { label: string; value: number; title?: string; href?: string };

const nf = (v: number, money?: boolean) => (money ? fmtMoney(v) : v.toLocaleString('ru-RU'));
const pct = (v: number, total: number) => (total ? `${Math.round((v / total) * 100)}%` : '');

function Head({ title, total }: { title: string; total?: string }) {
  return <div className="chart-head"><h2>{title}</h2>{total && <span className="total">{total}</span>}</div>;
}

// Горизонтальные полосы: подпись и значение сверху, тонкая полоса снизу.
export function BarList({ title, bars, money, unit, share = true, className = '' }: {
  title: string; bars: Bar[]; money?: boolean; unit?: string; share?: boolean; className?: string;
}) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  const total = bars.reduce((a, b) => a + b.value, 0);
  return (
    <section className={`panel chart ${className}`}>
      <Head title={title} total={share && bars.length > 1 ? `всего ${nf(Math.round(total * 10) / 10, money)}${unit ? ` ${unit}` : ''}` : undefined} />
      {!bars.length ? <p className="muted small" style={{ margin: 0 }}>Нет данных.</p> : (
        <div className="blist">
          {bars.map((b) => {
            const body = (
              <>
                <div className="brow-top">
                  <span className="lbl">{b.label}</span>
                  <span className="v">{nf(b.value, money)}{share && total > 0 && <small>{pct(b.value, total)}</small>}</span>
                </div>
                <div className="btrack"><span className="bfill" style={{ width: `${(b.value / max) * 100}%` }} /></div>
              </>
            );
            const tip = `${b.label}: ${nf(b.value, money)}${unit ? ` ${unit}` : ''}${b.title ? ` — ${b.title}` : ''}`;
            return b.href
              ? <Link key={b.label} className="brow" href={b.href} title={tip}>{body}</Link>
              : <div key={b.label} className="brow" title={tip}>{body}</div>;
          })}
        </div>
      )}
    </section>
  );
}

// Цвета частей — --s1…--s6 в globals.css: палитра категорий, проверенная на дальтонизм, в постоянном порядке.

// Кольцо с легендой: для долей (вид закупки, порталы). Больше 6 частей — остаток в «Другое».
export function Donut({ title, parts, center = 'всего' }: { title: string; parts: Bar[]; center?: string }) {
  let list = parts.filter((p) => p.value > 0);
  if (list.length > 6) {
    const rest = list.slice(5).reduce((a, p) => a + p.value, 0);
    list = [...list.slice(0, 5), { label: 'Другое', value: rest }];
  }
  const total = list.reduce((a, p) => a + p.value, 0);
  const R = 52, C = 2 * Math.PI * R, GAP = list.length > 1 ? 2 : 0;
  let off = 0;
  return (
    <section className="panel chart">
      <Head title={title} />
      {!total ? <p className="muted small" style={{ margin: 0 }}>Нет данных.</p> : (
        <div className="donut-wrap">
          <svg className="donut" viewBox="0 0 140 140" role="img" aria-label={title}>
            <g transform="rotate(-90 70 70)">
              {list.map((p, i) => {
                const len = (p.value / total) * C;
                const el = (
                  <circle key={p.label} className="seg-arc" cx="70" cy="70" r={R} data-i={i}
                    stroke={`var(--s${i + 1})`} strokeDasharray={`${Math.max(0.5, len - GAP)} ${C}`} strokeDashoffset={-off}>
                    <title>{`${p.label}: ${nf(p.value)} (${pct(p.value, total)})`}</title>
                  </circle>
                );
                off += len;
                return el;
              })}
            </g>
            <text className="c-val" x="70" y="72" textAnchor="middle">{nf(total)}</text>
            <text className="c-lbl" x="70" y="90" textAnchor="middle">{center}</text>
          </svg>
          <ul className="legend">
            {list.map((p, i) => (
              <li key={p.label} title={p.title}><i style={{ background: `var(--s${i + 1})` }} /><span>{p.label}</span><b>{nf(p.value)}</b><small>{pct(p.value, total)}</small></li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

// Столбцы по дням с подсказкой при наведении.
export function Columns({ title, data, className = '' }: { title: string; data: { d: string; n: number }[]; className?: string }) {
  const max = Math.max(1, ...data.map((x) => x.n));
  const sum = data.reduce((a, x) => a + x.n, 0);
  const dm = (d: string) => `${d.slice(8)}.${d.slice(5, 7)}`;
  const step = data.length > 16 ? 3 : 2;
  return (
    <section className={`panel chart ${className}`}>
      <Head title={title} total={`${sum.toLocaleString('ru-RU')} за ${data.length} дн.`} />
      <div className="vcols" aria-label={title}>
        {data.map((x) => (
          <div key={x.d} className="vcol">
            <i style={{ height: `${(x.n / max) * 100}%` }} />
            <span className="tip"><b>{x.n}</b> · {dm(x.d)}</span>
          </div>
        ))}
      </div>
      <div className="vcols-x">{data.map((x, i) => <span key={x.d}>{(data.length - 1 - i) % step ? '' : dm(x.d)}</span>)}</div>
      <p className="chart-foot">В среднем {Math.round(sum / Math.max(1, data.length))} в день, максимум {max}.</p>
    </section>
  );
}
