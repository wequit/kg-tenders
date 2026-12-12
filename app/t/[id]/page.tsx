import { redirect, notFound } from 'next/navigation';
import { sql, ensureSchema } from '@/lib/db';
import { memberUser } from '@/lib/auth';
import { SOURCES } from '@/lib/dict';
import { fmtMoney, fmtDateLong, daysLeft, leftLabel } from '@/lib/fmt';
import TeamPanel from './TeamPanel';
import Shell from '../../Shell';
import MatchPanel from './MatchPanel';
import { loadIndex, picksFor } from '@/lib/matchrun';
import { computeTender, type TDetails } from '@/lib/match';

export const dynamic = 'force-dynamic';

type FileRef = { name: string; url: string };
type Item = { okgz?: string | null; unit?: string | null; qty?: number | null; price?: number | null; spec?: string | null; files?: FileRef[]; tz?: string | null };
type Lot = { number?: string; name?: string; amount?: number | null; place?: string | null; period?: string | null; condition?: string | null; incoterm?: string | null; okgz?: string | null; items?: Item[]; files?: FileRef[]; tz?: string | null };
type Details = {
  files?: FileRef[]; tz?: string | null;
  lots?: Lot[]; quals?: { title: string; req: string }[]; org_address?: string | null; org_phone?: string | null; org_inn?: string | null;
  currency?: string | null; validity_days?: string | number | null; gopp?: string | null; format?: string | null; eval?: string | null;
  payment?: string | null; prepayment?: string | null; guarantee?: string | null; related?: string | null; contact?: string | null;
};

export default async function TenderPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await memberUser();
  if (!me) redirect('/login');
  await ensureSchema();
  const { id } = await params;
  const [t] = await sql.query(
    `select t.*, t.amount::float8 as amount, coalesce(m.status, 'new') as status, m.assignee, m.updated_by, m.updated_at
     from tenders t left join marks m on m.tender_id = t.id where t.id = $1`, [decodeURIComponent(id)]);
  if (!t) notFound();
  const comments = await sql.query('select id, author, text, created_at from comments where tender_id = $1 order by created_at', [t.id]);
  const d: Details = t.details || {};
  const idx = d.lots?.length ? await loadIndex() : null;
  const match = idx && idx.items.length ? computeTender(idx, d as TDetails, t.deadline, (await picksFor([t.id]))[t.id]) : null;
  const src = SOURCES[t.source];
  const left = daysLeft(t.deadline);
  const conds: [string, unknown][] = [
    ['Способ закупки', t.method], ['Вид', t.kind], ['Формат', d.format], ['Оценка', d.eval], ['Валюта предложения', d.currency],
    ['Срок действия предложения, дней', d.validity_days], ['Гарантийное обеспечение (ГОПП)', d.gopp], ['Оплата', d.payment],
    ['Аванс', d.prepayment], ['Гарантия на товар', d.guarantee], ['Сопутствующие услуги', d.related], ['Категория', t.category],
  ];

  return (
    <Shell user={me.name} isAdmin={me.role === 'admin'}>
    <div className="app">
      <header className="topbar">
        <a href="/" className="back">← Все тендеры</a>
      </header>
      <div className="detail">
        <main>
          <div className="card-top">
            <span className="badge" style={{ color: src?.color, background: `${src?.color}14` }}>{src?.name || t.source}</span>
            {t.region && <span className="badge gray">{t.region}</span>}
            <span className="muted small">№ {t.number}</span>
          </div>
          <h1 className="d-title">{t.title}</h1>
          <div className="d-org">{t.org}</div>

          <div className="d-keys">
            <div><span>Планируемая сумма</span><b>{t.amount != null ? `${fmtMoney(t.amount)} сом` : '—'}</b></div>
            <div><span>Подача до</span><b className={left < 2 ? 'hot-text' : ''}>{fmtDateLong(t.deadline)}</b><small>{leftLabel(left)}</small></div>
            <div><span>Опубликован</span><b>{fmtDateLong(t.published_at)}</b></div>
            <div><span>Лотов</span><b>{d.lots?.length ?? '—'}</b></div>
          </div>

          <a className="btn primary" href={t.url} target="_blank" rel="noreferrer">Открыть на портале ↗</a>
          {t.source === 'tenders.kg' && <p className="muted small">Подробности на tenders.kg видны после входа на их сайте.</p>}

          {!t.details && t.source !== 'tenders.kg' && (
            <div className="note-box">Подробности (лоты, товары, условия) ещё собираются. Они появятся после ближайшего сбора.</div>
          )}

          {!!d.lots?.length && (
            <section className="d-section">
              <h2>Сверка с прайсами</h2>
              {match ? <MatchPanel id={t.id} initial={match} catalog={idx!.items.length} />
                : <div className="note-box">Прайсы ещё не загружены. Загрузите их на странице <a href="/prices">«Прайсы»</a>.</div>}
            </section>
          )}

          {!!d.lots?.length && (
            <section className="d-section">
              <h2>Лоты и товары</h2>
              {d.lots.map((l, i) => (
                <div key={i} className="lot">
                  <div className="lot-head">
                    <span className="lot-no">{l.number || `Лот ${i + 1}`}</span>
                    <b>{l.name}</b>
                    <span className="lot-sum">{l.amount != null ? `${fmtMoney(l.amount)} сом` : ''}</span>
                  </div>
                  <div className="lot-meta">
                    {l.place && <span>📍 {l.place}</span>}
                    {l.period && <span>🚚 {l.period}</span>}
                    {l.incoterm && <span>Инкотермс: {l.incoterm}</span>}
                    {l.condition && <span>{l.condition}</span>}
                    {l.okgz && <span>ОКГЗ: {l.okgz}</span>}
                  </div>
                  <Files files={l.files} />
                  {!!l.items?.length && (
                    <table className="items">
                      <thead><tr><th>Товар / ОКГЗ</th><th>Кол-во</th><th>Цена за ед.</th><th>Техническая спецификация</th></tr></thead>
                      <tbody>
                        {l.items.map((it, j) => (
                          <tr key={j}>
                            <td>{it.okgz}</td>
                            <td className="nowrap">{it.qty ?? '—'} {it.unit}</td>
                            <td className="nowrap">{it.price != null ? fmtMoney(it.price) : '—'}</td>
                            <td className="spec">{it.spec}<Files files={it.files} read={!!it.tz} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              ))}
            </section>
          )}

          {!!d.files?.length && (
            <section className="d-section">
              <h2>Файлы тендера</h2>
              <Files files={d.files} read={!!d.tz} />
            </section>
          )}

          <section className="d-section">
            <h2>Условия</h2>
            <dl className="conds">
              {conds.filter(([, v]) => v != null && v !== '').map(([k, v]) => (<div key={k}><dt>{k}</dt><dd>{String(v)}</dd></div>))}
            </dl>
          </section>

          {!!d.quals?.length && (
            <section className="d-section">
              <h2>Квалификационные требования</h2>
              <ol className="quals">
                {d.quals.map((q, i) => <li key={i}><b>{q.title}</b><div>{q.req}</div></li>)}
              </ol>
            </section>
          )}

          <section className="d-section">
            <h2>Заказчик</h2>
            <dl className="conds">
              <div><dt>Организация</dt><dd>{t.org}</dd></div>
              {d.org_address && <div><dt>Адрес</dt><dd>{d.org_address}</dd></div>}
              {d.org_phone && <div><dt>Телефон</dt><dd><a href={`tel:${d.org_phone}`}>{d.org_phone}</a></dd></div>}
              {d.org_inn && <div><dt>ИНН</dt><dd>{d.org_inn}</dd></div>}
              {d.contact && <div><dt>Ответственный</dt><dd>{d.contact}</dd></div>}
            </dl>
          </section>
        </main>

        <TeamPanel id={t.id} me={me.name} status={t.status} assignee={t.assignee}
          comments={comments.map((c) => ({ id: c.id, author: c.author, text: c.text, created_at: String(c.created_at) }))} />
      </div>
    </div>
    </Shell>
  );
}

// Ссылки на файлы портала; «прочитан» — текст файла ТЗ учтён в сверке с прайсами.
function Files({ files, read }: { files?: FileRef[]; read?: boolean }) {
  if (!files?.length) return null;
  return (
    <div className="small" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
      {files.map((f, i) => <a key={i} href={f.url} target="_blank" rel="noreferrer">📎 {f.name}</a>)}
      {read && <span className="muted">· текст ТЗ учтён в сверке</span>}
    </div>
  );
}
