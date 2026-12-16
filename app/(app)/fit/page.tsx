import Link from 'next/link';
import { redirect } from 'next/navigation';
import { memberUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { CAT } from '@/lib/shared';
import { loadFit } from '@/lib/fitdata';
import { FIT, LOOK_WHY, type LookWhy } from '@/lib/fit';
import { STATUSES } from '@/lib/dict';
import { fmtMoney, fmtDate, daysLeft, leftLabel } from '@/lib/fmt';
import { PageHead, Pill } from '@/components/ui';
import { SeenMark, HideSeenToggle } from '@/components/Seen';
import { cookies } from 'next/headers';

export const dynamic = 'force-dynamic';

const TABS = ['fit', 'retail', 'maybe', 'partial', 'look', 'over', 'few', 'none', 'empty', 'nodata'] as const;
const NAME = (k: string) => (k === 'nodata' ? 'Нет данных' : FIT[k as keyof typeof FIT].name);
const HINT = (k: string) => (k === 'nodata' ? 'Подробности по тендеру ещё не собраны с портала — появятся после ближайшего сбора' : FIT[k as keyof typeof FIT].hint);

// Какие тендеры подходят под прайсы, какие нет и почему.
export default async function FitPage({ searchParams }: { searchParams: Promise<{ tab?: string; why?: string }> }) {
  const me = await memberUser();
  if (!me) redirect('/login');
  const { tab = 'fit', why } = await searchParams;
  const [all, [{ n: catalog }], seenRows, jar] = await Promise.all([
    loadFit(me.tg_id),
    sql.query(`select count(*)::int as n from ${CAT} c`, [me.tg_id]),
    sql.query('select tender_id from seen where tg_id = $1', [me.tg_id]).catch(() => []),
    cookies(),
  ]);
  const seen = new Set(seenRows.map((r) => r.tender_id as string));
  const hideSeen = jar.get('hide_seen')?.value === '1';
  const visible = hideSeen ? all.filter((t) => !seen.has(t.id)) : all;
  const count = (k: string) => visible.filter((t) => t.kind === k).length;
  const inTabAll = all.filter((t) => t.kind === tab);
  const seenInTab = inTabAll.filter((t) => seen.has(t.id)).length;
  const inTab = hideSeen ? inTabAll.filter((t) => !seen.has(t.id)) : inTabAll;
  const whyCount = (w: string) => inTab.filter((t) => t.why === w).length;
  const list = inTab.filter((t) => tab !== 'look' || !why || t.why === why)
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
          <div className="panel-head"><h2>{NAME(tab)}</h2><span className="muted small">{list.length} тендеров{seenInTab && !hideSeen ? ` · ${seenInTab} просмотрено` : ''}</span>
            <span style={{ marginLeft: 'auto' }}><HideSeenToggle on={hideSeen} count={seenInTab} /></span></div>
          {tab === 'look' && (
            <div className="tabs" style={{ margin: '4px 0' }}>
              <Link href="/fit?tab=look" className={`tab ${!why ? 'on' : ''}`}><b>{inTab.length}</b><span>Все</span></Link>
              {(Object.keys(LOOK_WHY) as LookWhy[]).filter((w) => whyCount(w)).map((w) => (
                <Link key={w} href={`/fit?tab=look&why=${w}`} className={`tab ${why === w ? 'on' : ''}`}><b>{whyCount(w)}</b><span>{LOOK_WHY[w]}</span></Link>
              ))}
            </div>
          )}
          <p className="muted small" style={{ margin: 0 }}>{HINT(tab)}.{list.length > shown.length ? ` Показаны первые ${shown.length} из ${list.length}.` : ''}</p>
          {!shown.length ? <p className="muted">{hideSeen && seenInTab ? 'Всё здесь уже просмотрено.' : 'Здесь пока пусто.'}</p> : (
            <table className="rows">
              <thead><tr><th>Тендер</th><th className="num">Сумма</th><th>Подача</th><th>Почему</th><th>Риски</th><th>Статус</th></tr></thead>
              <tbody>
                {shown.map((t) => {
                  const d = daysLeft(t.deadline);
                  const f = t.flags || {};
                  const st = STATUSES[t.status] || STATUSES.new;
                  return (
                    <tr key={t.id}>
                      <td><SeenMark id={t.id} initial={seen.has(t.id)} /><Link className="t-title" href={`/t/${encodeURIComponent(t.id)}`}>{t.title}</Link><div className="t-org">{t.org}{t.region ? ` · ${t.region}` : ''}</div></td>
                      <td className="nowrap num">{fmtMoney(t.amount)}</td>
                      <td className="nowrap" title={fmtDate(t.deadline)}><Pill tone={d < 2 ? 'hot' : d < 4 ? 'warn' : 'neutral'}>{leftLabel(d)}</Pill></td>
                      <td className="small">{t.reason}{t.kind === 'look' && t.base_kind !== 'nodata' && t.base_kind !== 'look' && t.goods ? <div className="muted">Сверка: {NAME(t.base_kind)}</div> : null}</td>
                      <td><div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {!t.has_match ? <span className="muted">—</span>
                          : f.gopp === 'money' ? <Pill tone={f.gopp_urgent || f.gopp_today ? 'hot' : 'warn'}>{f.gopp_urgent ? 'ГОПП деньгами, не успеть' : f.gopp_today ? 'ГОПП: перевести сегодня' : 'ГОПП деньгами'}</Pill>
                          : f.gopp === 'declaration' ? <Pill tone="ok">ГОПП декларацией</Pill>
                          : f.gopp === 'none' ? <Pill tone="ok">ГОПП: нет</Pill>
                          : <Pill tone="neutral">ГОПП: не указан</Pill>}
                        {f.sample && <Pill tone="warn">образец</Pill>}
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
