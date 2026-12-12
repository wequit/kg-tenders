import Link from 'next/link';
import { redirect } from 'next/navigation';
import { sql, ensureSchema } from '@/lib/db';
import { memberUser } from '@/lib/auth';
import { getSettings } from '@/lib/matchrun';
import { STATUSES } from '@/lib/dict';
import { fmtMoney, fmtBig, fmtDate, daysLeft, leftLabel } from '@/lib/fmt';
import { PageHead, Tile, Pill } from '@/components/ui';

export const dynamic = 'force-dynamic';

type Row = { id: string; title: string; org: string; amount: number | null; deadline: string; status: string; assignee: string | null;
  profit: number | null; profit_est: number | null; updated_at: string };

// Личное пространство: мои тендеры, что я отслеживаю, мои уведомления.
export default async function MePage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const me = await memberUser();
  if (!me) redirect('/login');
  await ensureSchema();
  const { saved } = await searchParams;
  const q = async (where: string) => (await sql.query(
    `select t.id, t.title, t.org, t.amount::float8 as amount, t.deadline, k.status, k.assignee, k.updated_at,
            m.profit::float8 as profit, m.profit_est::float8 as profit_est
     from marks k join tenders t on t.id = k.tender_id left join pmatches m on m.owner = $2 and m.tender_id = t.id
     where ${where} order by t.deadline < now(), t.deadline`, [me.name, me.tg_id])) as Row[];
  const mine = await q('k.assignee = $1');
  const watching = await q(`k.updated_by = $1 and (k.assignee is null or k.assignee <> $1) and k.status in ('watch', 'take')`);
  const favs = (await sql.query(
    `select t.id, t.title, t.org, t.amount::float8 as amount, t.deadline, coalesce(k.status, 'new') as status, k.assignee, f.at as updated_at,
            m.profit::float8 as profit, m.profit_est::float8 as profit_est
     from favorites f join tenders t on t.id = f.tender_id left join marks k on k.tender_id = t.id left join pmatches m on m.owner = $1 and m.tender_id = t.id
     where f.tg_id = $1 order by t.deadline < now(), t.deadline`, [me.tg_id])) as Row[];
  const [prefs] = await sql.query('select notify, min_profit::float8 as min_profit from user_prefs where tg_id = $1', [me.tg_id]);
  const s = await getSettings(me.tg_id);
  const open = mine.filter((t) => Date.parse(t.deadline) > Date.now());
  const potential = open.filter((t) => t.status !== 'reject').reduce((a, t) => a + Math.max(t.profit || 0, t.profit_est || 0), 0);

  return (
    <>
      <div className="pg">
        <PageHead title="Моё" sub="Ваши тендеры, избранное и уведомления." />
        <div className="kpis">
          <Tile value={open.length} label="моих открытых тендеров" />
          <Tile value={mine.filter((t) => t.status === 'submitted').length} label="подано заявок" />
          <Tile value={fmtBig(potential)} label="возможная прибыль, сом" hint="по моим открытым" />
          <Tile value={watching.length} label="отслеживаю" />
          <Tile value={favs.length} label="в избранном" />
        </div>
        <List title="Избранное" hint="Тендеры, отмеченные сердечком. Избранное видите только вы." rows={favs} />
        <List title="Мои тендеры" hint="Тендеры, которые вы взяли на себя кнопкой «Взять»." rows={mine} />
        <List title="Отслеживаю" hint="Тендеры, которым вы поставили «Смотрим» или «Берём», но не взяли на себя." rows={watching} />
        <section className="panel">
          <h2>Мои уведомления в Telegram</h2>
          {saved && <div className="note-box">Сохранено.</div>}
          <form method="post" action="/api/prefs" style={{ display: 'grid', gap: 10 }}>
            <label className="check" style={{ fontSize: 14 }}>
              <input type="checkbox" name="notify" defaultChecked={prefs?.notify ?? true} /> Присылать мне новые подходящие тендеры
            </label>
            <div className="form-grid">
              <label>Моя прибыль от, сом (пусто — общий порог {fmtMoney(s.minProfit)})
                <input type="number" name="min_profit" defaultValue={prefs?.min_profit ?? ''} placeholder={String(s.minProfit)} />
              </label>
            </div>
            <div><button className="btn primary">Сохранить</button></div>
          </form>
          {!s.notify && <p className="muted small" style={{ margin: 0 }}>Сейчас уведомления выключены для всей команды на странице «Прайсы».</p>}
        </section>
      </div>
    </>
  );
}

function List({ title, hint, rows }: { title: string; hint: string; rows: Row[] }) {
  return (
    <section className="panel">
      <div className="panel-head"><h2>{title}</h2><span className="muted small">{rows.length || ''}</span></div>
      <p className="muted small" style={{ margin: 0 }}>{hint}</p>
      {!rows.length ? <p className="muted" style={{ margin: 0 }}>Пока ничего.</p> : (
        <table className="rows">
          <thead><tr><th>Тендер</th><th className="num">Сумма</th><th className="num">Прибыль</th><th>Подача</th><th>Статус</th></tr></thead>
          <tbody>
            {rows.map((t) => {
              const d = daysLeft(t.deadline);
              const st = STATUSES[t.status] || STATUSES.new;
              return (
                <tr key={t.id} style={{ opacity: d < 0 || t.status === 'reject' ? 0.55 : 1 }}>
                  <td><Link className="t-title" href={`/t/${encodeURIComponent(t.id)}`}>{t.title}</Link><div className="t-org">{t.org}</div></td>
                  <td className="nowrap num">{fmtMoney(t.amount)}</td>
                  <td className="nowrap num">{t.profit ? <Pill tone="ok">{fmtMoney(t.profit)}</Pill> : t.profit_est ? <Pill tone="ok" dashed>≈{fmtMoney(t.profit_est)}</Pill> : '—'}</td>
                  <td className="nowrap" title={fmtDate(t.deadline)}>{d < 0 ? <span className="muted">прошёл</span> : <Pill tone={d < 2 ? 'hot' : d < 4 ? 'warn' : 'neutral'}>{leftLabel(d)}</Pill>}</td>
                  <td className="nowrap"><span className="dot" style={{ ['--c' as string]: st.color }} />{st.name}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
