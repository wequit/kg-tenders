import Link from 'next/link';
import { redirect } from 'next/navigation';
import { memberUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { loadFit } from '@/lib/fitdata';
import { FIT } from '@/lib/fit';
import { STATUSES } from '@/lib/dict';
import { fmtMoney, fmtDate, daysLeft, leftLabel } from '@/lib/fmt';
import { PageHead, Pill } from '@/components/ui';

export const dynamic = 'force-dynamic';

const TABS = ['fit', 'maybe', 'partial', 'over', 'few', 'none', 'empty', 'nodata'] as const;
const NAME = (k: string) => (k === 'nodata' ? 'Нет данных' : FIT[k as keyof typeof FIT].name);
const HINT = (k: string) => (k === 'nodata' ? 'Подробности по тендеру ещё не собраны с портала — появятся после ближайшего сбора' : FIT[k as keyof typeof FIT].hint);

// Какие тендеры подходят под прайсы, какие нет и почему.
export default async function FitPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const me = await memberUser();
  if (!me) redirect('/login');
  const { tab = 'fit' } = await searchParams;
  const all = await loadFit(me.tg_id);
  const [{ n: catalog }] = await sql.query('select count(*)::int as n from pcatalog where owner = $1', [me.tg_id]);
  const count = (k: string) => all.filter((t) => t.kind === k).length;
  const list = all.filter((t) => t.kind === tab)
    .sort((a, b) => Math.max(b.profit || 0, b.profit_est || 0, b.profit_part || 0) - Math.max(a.profit || 0, a.profit_est || 0, a.profit_part || 0) || (b.amount || 0) - (a.amount || 0));
  const shown = list.slice(0, 300);
  return (
    <>
      <div className="pg">
        <PageHead title="Подходящие тендеры" sub="Открытые тендеры на товары, сверенные с вашими прайсами. Сначала самые прибыльные." />
        {!catalog && <div className="note-box">У вас ещё нет своих прайсов, поэтому сверять не с чем. Загрузите их на странице <Link href="/prices">«Прайсы»</Link> — сверка, прибыль и уведомления будут по вашим ценам.</div>}
        <div className="tabs">
          {TABS.map((k) => (
            <Link key={k} href={`/fit?tab=${k}`} className={`tab ${tab === k ? 'on' : ''}`} title={HINT(k)}><b>{count(k)}</b><span>{NAME(k)}</span></Link>
          ))}
        </div>
        <section className="panel">
          <div className="panel-head"><h2>{NAME(tab)}</h2><span className="muted small">{list.length} тендеров</span></div>
          <p className="muted small" style={{ margin: 0 }}>{HINT(tab)}.{list.length > shown.length ? ` Показаны первые ${shown.length} из ${list.length}.` : ''}</p>
          {!shown.length ? <p className="muted">Здесь пока пусто.</p> : (
            <table className="rows">
              <thead><tr><th>Тендер</th><th className="num">Сумма</th><th>Подача</th><th>Почему</th><th>Риски</th><th>Статус</th></tr></thead>
              <tbody>
                {shown.map((t) => {
                  const d = daysLeft(t.deadline);
                  const f = t.flags || {};
                  const st = STATUSES[t.status] || STATUSES.new;
                  return (
                    <tr key={t.id}>
                      <td><Link className="t-title" href={`/t/${encodeURIComponent(t.id)}`}>{t.title}</Link><div className="t-org">{t.org}{t.region ? ` · ${t.region}` : ''}</div></td>
                      <td className="nowrap num">{fmtMoney(t.amount)}</td>
                      <td className="nowrap" title={fmtDate(t.deadline)}><Pill tone={d < 2 ? 'hot' : d < 4 ? 'warn' : 'neutral'}>{leftLabel(d)}</Pill></td>
                      <td className="small">{t.reason}</td>
                      <td title={f.experience || ''}><div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {f.gopp_urgent && <Pill tone="hot">ГОПП деньгами</Pill>}
                        {f.sample && <Pill tone="warn">образец</Pill>}
                        {f.experience && (f.exp_ok ? <Pill tone="ok">опыт: {f.exp_ok}</Pill> : <Pill tone="warn">опыт</Pill>)}
                        {!f.gopp_urgent && !f.sample && !f.experience && <span className="muted">—</span>}
                      </div></td>
                      <td className="small nowrap"><span className="dot" style={{ ['--c' as string]: st.color }} />{st.name}{t.assignee ? ` · ${t.assignee}` : ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </>
  );
}
