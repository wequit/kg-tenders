import Link from 'next/link';
import { redirect } from 'next/navigation';
import { memberUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { loadFit } from '@/lib/fitdata';
import { FIT } from '@/lib/fit';
import { STATUSES } from '@/lib/dict';
import { fmtMoney, fmtDate, daysLeft, leftLabel } from '@/lib/fmt';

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
        <h1>Подходящие тендеры</h1>
        <p className="muted" style={{ margin: 0 }}>Открытые тендеры на товары, сверенные с вашими прайсами. Порядок: сначала самые прибыльные.</p>
        {!catalog && <div className="note-box">У вас ещё нет своих прайсов, поэтому сверять не с чем. Загрузите их на странице <Link href="/prices">«Прайсы»</Link> — сверка, прибыль и уведомления будут по вашим ценам.</div>}
        <div className="tabs">
          {TABS.map((k) => (
            <Link key={k} href={`/fit?tab=${k}`} className={`tab ${tab === k ? 'on' : ''}`} title={HINT(k)}><b>{count(k)}</b><span>{NAME(k)}</span></Link>
          ))}
        </div>
        <section className="panel">
          <h2>{NAME(tab)}</h2>
          <p className="muted small" style={{ margin: 0 }}>{HINT(tab)}.{list.length > shown.length ? ` Показаны первые ${shown.length} из ${list.length}.` : ''}</p>
          {!shown.length ? <p className="muted">Здесь пока пусто.</p> : (
            <table className="rows">
              <thead><tr><th>Тендер</th><th>Сумма</th><th>Подача</th><th>Почему</th><th>Риски</th><th>Статус</th></tr></thead>
              <tbody>
                {shown.map((t) => {
                  const d = daysLeft(t.deadline);
                  const f = t.flags || {};
                  const risks = [f.gopp_urgent && 'ГОПП деньгами, мало дней', f.sample && 'образец', f.experience && (f.exp_ok ? `опыт ок (${f.exp_ok})` : 'опыт')].filter(Boolean).join(', ');
                  return (
                    <tr key={t.id}>
                      <td><Link className="t-title" href={`/t/${encodeURIComponent(t.id)}`}>{t.title}</Link><div className="t-org">{t.org}{t.region ? ` · ${t.region}` : ''}</div></td>
                      <td className="nowrap">{fmtMoney(t.amount)}</td>
                      <td className="nowrap" title={fmtDate(t.deadline)}><span className={d < 2 ? 'hot-text' : ''}>{leftLabel(d)}</span></td>
                      <td>{t.reason}</td>
                      <td className="small" title={f.experience || ''}>{risks || '—'}</td>
                      <td className="small">{STATUSES[t.status]?.name}{t.assignee ? ` · ${t.assignee}` : ''}</td>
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
