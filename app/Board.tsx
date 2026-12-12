'use client';

import { useEffect, useMemo, useState } from 'react';
import { SOURCES, STATUSES, REGIONS, OKGZ, PRESETS } from '@/lib/dict';
import { fmtMoney, fmtDate, daysLeft, leftLabel, norm } from '@/lib/fmt';
import { SkCards, Sk } from './Skeleton';

export type Tender = {
  id: string; source: string; number: string; title: string; org: string; kind: string | null; method: string | null;
  category: string | null; region: string | null; amount: number | null; published_at: string | null; deadline: string | null;
  url?: string; first_seen: string; okgz: string[] | null; has_details: boolean; lots: number; items: string | null; lot_names?: string | null;
  status: string; assignee: string | null; note?: string | null; updated_by: string | null; updated_at?: string | null; comments: number;
  profit: number | null; profit_est: number | null; profit_part?: number | null; cost: number | null; items_total: number | null; items_exact: number | null; items_possible: number | null;
  flags: { gopp: string | null; gopp_urgent: boolean; workdays: number | null; sample: boolean; experience: string | null; slow_supplier: boolean;
    exp_need?: number | null; exp_ok?: string | null; gopp_today?: boolean } | null;
};

type Filters = {
  q: string; preset: string; sources: string[]; kinds: string[]; regions: string[]; methods: string[]; okgz: string[];
  minSum: string; maxSum: string; minDays: string; maxDays: string; published: string; status: string;
  onlyNew: boolean; mine: boolean; sort: string;
  minProfit: string; useEst: boolean; onlyMatched: boolean; hideGoppUrgent: boolean; hideSample: boolean; hideExp: boolean;
};
const DEFAULT: Filters = {
  q: '', preset: 'it', sources: Object.keys(SOURCES), kinds: ['Товары'], regions: [], methods: [], okgz: [],
  minSum: '300000', maxSum: '', minDays: '1', maxDays: '', published: '', status: 'active', onlyNew: false, mine: false, sort: 'new',
  minProfit: '', useEst: true, onlyMatched: false, hideGoppUrgent: true, hideSample: false, hideExp: false,
};
// С галочкой «похожие» считаем и прибыль по частично закрытым лотам (остальное докупить на стороне).
const profitOf = (t: Tender, est: boolean) => Math.max(t.profit || 0, est ? Math.max(t.profit_est || 0, t.profit_part || 0) : 0);
const SUM_CHIPS: [string, string, string][] = [['до 500 тыс.', '', '500000'], ['500 тыс.–2 млн', '500000', '2000000'], ['2–10 млн', '2000000', '10000000'], ['от 10 млн', '10000000', '']];

export default function Board({ user }: { user: string }) {
  const [data, setData] = useState<Tender[]>([]);
  const [runs, setRuns] = useState<Record<string, { at: string; open?: number; error?: string }>>({});
  const [loading, setLoading] = useState(true);
  const [minProfitDefault, setMinProfitDefault] = useState(40000);
  const [f, setF] = useState<Filters>(DEFAULT);
  const [showFilters, setShowFilters] = useState(false);
  const [limit, setLimit] = useState(60);
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => { setF((x) => ({ ...x, [k]: v })); setLimit(60); };
  const toggle = (k: 'sources' | 'kinds' | 'regions' | 'methods' | 'okgz', v: string) =>
    set(k, f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v]);

  useEffect(() => {
    try { const s = localStorage.getItem('taptym.filters'); if (s) setF({ ...DEFAULT, ...JSON.parse(s) }); } catch { /* */ }
    // Сначала показываем прошлый список из кеша браузера (мгновенно), потом тихо подменяем свежим.
    const apply = (j: { cols?: string[]; rows?: unknown[][]; tenders?: Tender[]; sources?: Record<string, { at: string; open?: number; error?: string }>; minProfit?: number }) => {
      const list = j.tenders || (j.rows || []).map((r) => Object.fromEntries((j.cols || []).map((c, i) => [c, r[i]])) as Tender);
      setData(list); setRuns(j.sources || {}); setMinProfitDefault(j.minProfit || 40000); setLoading(false);
    };
    try { const c = sessionStorage.getItem('taptym.list'); if (c) apply(JSON.parse(c)); } catch { /* */ }
    fetch('/api/tenders').then(async (r) => {
      if (r.status === 401) return void (location.href = '/login');
      const txt = await r.text();
      apply(JSON.parse(txt));
      try { sessionStorage.setItem('taptym.list', txt); } catch { /* кеш не влез — не страшно */ }
    });
  }, []);
  useEffect(() => { localStorage.setItem('taptym.filters', JSON.stringify(f)); }, [f]);

  // Значения для фильтров с количеством.
  const facets = useMemo(() => {
    const c = { sources: {} as Record<string, number>, regions: {} as Record<string, number>, methods: {} as Record<string, number>, okgz: {} as Record<string, number>, kinds: {} as Record<string, number> };
    for (const t of data) {
      c.sources[t.source] = (c.sources[t.source] || 0) + 1;
      c.regions[t.region || '—'] = (c.regions[t.region || '—'] || 0) + 1;
      if (t.method) c.methods[t.method] = (c.methods[t.method] || 0) + 1;
      if (t.kind) c.kinds[t.kind] = (c.kinds[t.kind] || 0) + 1;
      for (const d of new Set((t.okgz || []).map((x) => x.slice(0, 2)))) c.okgz[d] = (c.okgz[d] || 0) + 1;
    }
    return c;
  }, [data]);

  const rows = useMemo(() => {
    const preset = PRESETS.find((p) => p.id === f.preset)?.words || '';
    const words = norm(f.q || preset).split(/[\s,]+/).filter(Boolean);
    const lo = parseFloat(f.minSum) || 0, hi = parseFloat(f.maxSum) || Infinity;
    const dmin = f.minDays === '' ? -1 : parseFloat(f.minDays), dmax = parseFloat(f.maxDays) || Infinity;
    const pubFrom = f.published ? Date.now() - parseFloat(f.published) * 864e5 : 0;
    const dayAgo = Date.now() - 864e5;
    const out = data.filter((t) => {
      if (!f.sources.includes(t.source)) return false;
      if (f.kinds.length && t.kind && !f.kinds.includes(t.kind)) return false;
      if (f.regions.length && !f.regions.includes(t.region || '—')) return false;
      if (f.methods.length && !f.methods.includes(t.method || '')) return false;
      if (f.okgz.length && !(t.okgz || []).some((c) => f.okgz.includes(c.slice(0, 2)))) return false;
      if (t.amount != null && (t.amount < lo || t.amount > hi)) return false;
      const d = daysLeft(t.deadline);
      if (d < dmin || d > dmax) return false;
      if (pubFrom && t.published_at && Date.parse(t.published_at) < pubFrom) return false;
      if (f.status === 'active' && t.status === 'reject') return false;
      if (f.status !== 'active' && f.status !== 'all' && t.status !== f.status) return false;
      if (f.onlyNew && Date.parse(t.first_seen) < dayAgo) return false;
      if (f.mine && t.assignee !== user) return false;
      const pmin = parseFloat(f.minProfit) || 0;
      if (pmin && profitOf(t, f.useEst) < pmin) return false;
      if (f.onlyMatched && !(t.items_exact || (f.useEst && t.items_possible))) return false;
      if (f.hideGoppUrgent && t.flags?.gopp_urgent) return false;
      if (f.hideSample && t.flags?.sample) return false;
      if (f.hideExp && t.flags?.experience && !t.flags.exp_ok) return false;
      if (words.length) {
        const hay = norm(`${t.title} ${t.lot_names ?? ''} ${t.items ?? ''} ${t.category ?? ''} ${t.org} ${t.number}`);
        if (!words.some((w) => hay.includes(w))) return false;
      }
      return true;
    });
    const by: Record<string, (a: Tender, b: Tender) => number> = {
      new: (a, b) => Date.parse(b.published_at || '0') - Date.parse(a.published_at || '0'),
      deadline: (a, b) => Date.parse(a.deadline || '0') - Date.parse(b.deadline || '0'),
      sumDesc: (a, b) => (b.amount ?? -1) - (a.amount ?? -1),
      sumAsc: (a, b) => (a.amount ?? 9e15) - (b.amount ?? 9e15),
      profit: (a, b) => profitOf(b, f.useEst) - profitOf(a, f.useEst),
    };
    return out.sort(by[f.sort] || by.new);
  }, [data, f, user]);

  const total = rows.reduce((s, t) => s + (t.amount || 0), 0);
  const newToday = data.filter((t) => Date.parse(t.first_seen) > Date.now() - 864e5).length;
  const mineCount = data.filter((t) => t.assignee === user).length;
  const open = data.filter((t) => daysLeft(t.deadline) > 0);
  const totalAll = open.reduce((s, t) => s + (t.amount || 0), 0);
  const fitExact = open.filter((t) => (t.profit || 0) > 0).length;
  const fitEst = open.filter((t) => !(t.profit || 0) && (t.profit_est || 0) > 0).length;
  const potential = open.reduce((s, t) => s + profitOf(t, true), 0);
  const soon = open.filter((t) => daysLeft(t.deadline) <= 2).length;
  const inWork = data.filter((t) => t.status === 'watch' || t.status === 'take').length;
  const submitted = data.filter((t) => t.status === 'submitted').length;

  async function mark(id: string, patch: Partial<Pick<Tender, 'status' | 'assignee'>>) {
    setData((d) => d.map((t) => (t.id === id ? { ...t, ...patch, updated_by: user } : t)));
    await fetch('/api/mark', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...patch }) });
  }

  const activeCount = Object.entries(f).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(DEFAULT[k as keyof Filters])).length;

  return (
    <div className="app">
      <header className="topbar">
        <div className="search">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input placeholder="Поиск по названию, лотам, товарам, заказчику, номеру…" value={f.q} onChange={(e) => set('q', e.target.value)} />
          {f.q && <button className="x" onClick={() => set('q', '')}>×</button>}
        </div>
      </header>

      <section className="stats">
        <Stat v={loading ? null : data.length.toLocaleString('ru-RU')} l={`открытых тендеров · +${newToday} за сутки`} />
        <Stat v={loading ? null : `${fmtMoney(totalAll / 1e6)} млн`} l="общая сумма открытых, сом" />
        <Stat v={loading ? null : `${fitExact} / ${fitEst}`} l="подходят по прайсам: точно / по похожим" href="/fit" />
        <Stat v={loading ? null : fmtMoney(potential)} l="возможная прибыль по подходящим, сом" href="/fit?tab=maybe" />
        <Stat v={loading ? null : String(soon)} l="подача в ближайшие 2 дня" onClick={() => { set('minDays', ''); set('maxDays', '2'); }} />
        <Stat v={loading ? null : `${inWork} / ${submitted}`} l="в работе у команды / подано" onClick={() => set('status', f.status === 'take' ? 'active' : 'take')} />
        <Stat v={loading ? null : String(mineCount)} l={f.mine ? 'показаны мои' : 'взяты мной'} onClick={() => set('mine', !f.mine)} />
        <Stat v={loading ? null : String(rows.length)} l={`по фильтрам · ${fmtMoney(total)} сом`} />
        <div className="sources-status">
          {Object.entries(runs).map(([k, r]) => (
            <span key={k} className={`src-dot ${r.error ? 'bad' : ''}`} title={r.error || `${r.open} открытых`}>{k} · {fmtDate(r.at)}</span>
          ))}
        </div>
      </section>

      <div className="layout">
        <aside className={`filters ${showFilters ? 'open' : ''}`}>
          <div className="f-head"><b>Фильтры</b>{activeCount > 0 && <button className="link" onClick={() => setF(DEFAULT)}>Сбросить</button>}</div>

          <Group title="Что ищем">
            <div className="chips">
              {PRESETS.map((p) => (
                <button key={p.id} className={`chip ${f.preset === p.id && !f.q ? 'on' : ''}`} onClick={() => { set('preset', p.id); set('q', ''); }} title={p.words}>{p.name}</button>
              ))}
            </div>
          </Group>

          <Group title="По прайсам">
            <div className="range">
              <input type="number" placeholder="прибыль от, сом" value={f.minProfit} onChange={(e) => set('minProfit', e.target.value)} />
            </div>
            <div className="chips small">
              {[['', 'Любая'], [String(minProfitDefault), `от ${Math.round(minProfitDefault / 1000)} тыс.`], ['100000', 'от 100 тыс.']].map(([v, n]) => (
                <button key={n} className={`chip ${f.minProfit === v ? 'on' : ''}`} onClick={() => set('minProfit', v)}>{n}</button>
              ))}
            </div>
            <Check on={f.onlyMatched} onChange={() => set('onlyMatched', !f.onlyMatched)} label="Есть товары из прайсов" />
            <Check on={f.useEst} onChange={() => set('useEst', !f.useEst)} label="Учитывать похожие и частичные" />
            <Check on={f.hideGoppUrgent} onChange={() => set('hideGoppUrgent', !f.hideGoppUrgent)} label="Скрыть ГОПП деньгами < 2 раб. дней" />
            <Check on={f.hideSample} onChange={() => set('hideSample', !f.hideSample)} label="Скрыть, где нужен образец" />
            <Check on={f.hideExp} onChange={() => set('hideExp', !f.hideExp)} label="Скрыть, где нашего опыта не хватает" />
          </Group>

          <Group title="Сумма, сом">
            <div className="range">
              <input type="number" placeholder="от" value={f.minSum} onChange={(e) => set('minSum', e.target.value)} />
              <span>—</span>
              <input type="number" placeholder="до" value={f.maxSum} onChange={(e) => set('maxSum', e.target.value)} />
            </div>
            <div className="chips small">
              {SUM_CHIPS.map(([n, a, b]) => (
                <button key={n} className={`chip ${f.minSum === a && f.maxSum === b ? 'on' : ''}`} onClick={() => { set('minSum', a); set('maxSum', b); }}>{n}</button>
              ))}
            </div>
          </Group>

          <Group title="До окончания подачи, дней">
            <div className="range">
              <input type="number" placeholder="от" value={f.minDays} onChange={(e) => set('minDays', e.target.value)} />
              <span>—</span>
              <input type="number" placeholder="до" value={f.maxDays} onChange={(e) => set('maxDays', e.target.value)} />
            </div>
          </Group>

          <Group title="Опубликован">
            <div className="chips small">
              {[['', 'Когда угодно'], ['1', 'За сутки'], ['3', '3 дня'], ['7', 'Неделя']].map(([v, n]) => (
                <button key={v} className={`chip ${f.published === v ? 'on' : ''}`} onClick={() => set('published', v)}>{n}</button>
              ))}
            </div>
          </Group>

          <Group title="Вид закупки">
            {['Товары', 'Услуги', 'Работы'].map((k) => <Check key={k} on={f.kinds.includes(k)} onChange={() => toggle('kinds', k)} label={k} n={facets.kinds[k]} />)}
          </Group>

          <Group title="Портал">
            {Object.entries(SOURCES).map(([k, s]) => <Check key={k} on={f.sources.includes(k)} onChange={() => toggle('sources', k)} label={s.name} n={facets.sources[k]} dot={s.color} />)}
          </Group>

          <Group title="Регион" collapsible>
            {[...REGIONS, '—'].map((r) => <Check key={r} on={f.regions.includes(r)} onChange={() => toggle('regions', r)} label={r === '—' ? 'Не определён' : r} n={facets.regions[r]} />)}
          </Group>

          <Group title="Категория ОКГЗ" collapsible>
            {Object.entries(facets.okgz).sort((a, b) => b[1] - a[1]).map(([c, n]) => (
              <Check key={c} on={f.okgz.includes(c)} onChange={() => toggle('okgz', c)} label={`${c} · ${OKGZ[c] || 'Раздел ' + c}`} n={n} />
            ))}
            {!Object.keys(facets.okgz).length && <p className="muted small">Появится, когда соберутся подробности по тендерам.</p>}
          </Group>

          <Group title="Способ закупки" collapsible>
            {Object.entries(facets.methods).sort((a, b) => b[1] - a[1]).map(([m, n]) => <Check key={m} on={f.methods.includes(m)} onChange={() => toggle('methods', m)} label={m} n={n} />)}
          </Group>

          <Group title="Работа команды">
            <select value={f.status} onChange={(e) => set('status', e.target.value)}>
              <option value="active">Все, кроме отказов</option>
              <option value="all">Все</option>
              {Object.entries(STATUSES).map(([k, s]) => <option key={k} value={k}>{s.name}</option>)}
            </select>
            <Check on={f.onlyNew} onChange={() => set('onlyNew', !f.onlyNew)} label="Только новые за сутки" />
            <Check on={f.mine} onChange={() => set('mine', !f.mine)} label="Только мои" />
          </Group>
        </aside>

        <main className="results">
          <div className="toolbar">
            <button className="btn ghost only-mobile" onClick={() => setShowFilters(!showFilters)}>Фильтры{activeCount ? ` · ${activeCount}` : ''}</button>
            <span className="muted">{loading ? 'Загрузка…' : `Найдено ${rows.length}`}</span>
            <select value={f.sort} onChange={(e) => set('sort', e.target.value)}>
              <option value="new">Сначала новые</option>
              <option value="deadline">Скоро закончится подача</option>
              <option value="sumDesc">Сумма по убыванию</option>
              <option value="sumAsc">Сумма по возрастанию</option>
              <option value="profit">Прибыль по прайсам</option>
            </select>
          </div>

          {loading && <SkCards n={9} />}
          <div className="cards">
            {rows.slice(0, limit).map((t) => <Card key={t.id} t={t} user={user} mark={mark} />)}
          </div>
          {!loading && !rows.length && <div className="empty">Ничего не нашлось. Попробуйте ослабить фильтры.</div>}
          {rows.length > limit && <button className="btn more" onClick={() => setLimit(limit + 60)}>Показать ещё ({rows.length - limit})</button>}
        </main>
      </div>
    </div>
  );
}

function Card({ t, user, mark }: { t: Tender; user: string; mark: (id: string, p: Partial<Pick<Tender, 'status' | 'assignee'>>) => void }) {
  const d = daysLeft(t.deadline);
  const src = SOURCES[t.source];
  const fresh = Date.parse(t.first_seen) > Date.now() - 864e5;
  const st = STATUSES[t.status] || STATUSES.new;
  return (
    <article className={`card st-${t.status}`}>
      <div className="card-top">
        <span className="badge" style={{ color: src?.color, background: `${src?.color}14` }}>{src?.short || t.source}</span>
        {t.region && <span className="badge gray">{t.region}</span>}
        {fresh && <span className="badge new">Новый</span>}
        <span className={`deadline ${d < 2 ? 'hot' : d < 5 ? 'warm' : ''}`} title={`Подача до ${fmtDate(t.deadline)}`}>{leftLabel(d)}</span>
      </div>
      <a className="card-title" href={`/t/${encodeURIComponent(t.id)}`}>{t.title}</a>
      <div className="card-org">{t.org}</div>
      {(t.items || t.lot_names) && <div className="card-items">{t.lots > 1 && <b>{t.lots} лотов: </b>}{(t.items || t.lot_names || '').slice(0, 220)}</div>}
      <MatchLine t={t} />
      <div className="card-sum">
        <span className="sum">{t.amount != null ? `${fmtMoney(t.amount)} сом` : 'Сумма не указана'}</span>
        <span className="muted small">{t.method}</span>
      </div>
      <div className="card-bottom">
        <select className="status" value={t.status} style={{ color: st.color, borderColor: `${st.color}55`, background: `${st.color}10` }}
          onChange={(e) => mark(t.id, { status: e.target.value })}>
          {Object.entries(STATUSES).map(([k, s]) => <option key={k} value={k}>{s.name}</option>)}
        </select>
        {t.assignee
          ? <button className="assignee" title={t.assignee === user ? 'Отказаться' : `Взял ${t.assignee}`} onClick={() => t.assignee === user && mark(t.id, { assignee: null })}>
              <span className="avatar sm">{t.assignee.slice(0, 1).toUpperCase()}</span>{t.assignee === user ? 'Я' : t.assignee}
            </button>
          : <button className="btn sm" onClick={() => mark(t.id, { assignee: user })}>Взять</button>}
        <a className="more-link" href={`/t/${encodeURIComponent(t.id)}`}>{t.comments > 0 && <span className="cm">💬 {t.comments}</span>}Подробнее →</a>
      </div>
    </article>
  );
}

function Group({ title, children, collapsible }: { title: string; children: React.ReactNode; collapsible?: boolean }) {
  const [open, setOpen] = useState(!collapsible);
  return (
    <div className="group">
      <button className="g-title" onClick={() => setOpen(!open)}>{title}<span>{open ? '−' : '+'}</span></button>
      {open && <div className="g-body">{children}</div>}
    </div>
  );
}

function Check({ on, onChange, label, n, dot }: { on: boolean; onChange: () => void; label: string; n?: number; dot?: string }) {
  return (
    <label className="check">
      <input type="checkbox" checked={on} onChange={onChange} />
      {dot && <i style={{ background: dot }} />}
      <span className="lbl">{label}</span>
      {n != null && <span className="n">{n}</span>}
    </label>
  );
}

function MatchLine({ t }: { t: Tender }) {
  const fl = t.flags;
  const p = t.profit || 0, pe = t.profit_est || 0, pp = t.profit_part || 0;
  const flags = fl ? [
    fl.gopp_urgent ? ['hot', `ГОПП деньгами, ${fl.workdays ?? 0} раб. дн.`] : fl.gopp_today ? ['hot', 'ГОПП: перевести сегодня'] : fl.gopp === 'money' ? ['warm', 'ГОПП деньгами'] : fl.gopp === 'declaration' ? ['ok', 'ГОПП декларацией'] : null,
    fl.sample ? ['warm', 'Образец'] : null,
    fl.experience ? (fl.exp_ok ? ['ok', `Опыт ок: ${fl.exp_ok}`] : fl.exp_need ? ['hot', `Опыт ${fmtMoney(fl.exp_need)}: не хватает`] : ['warm', 'Опыт']) : null,
    fl.slow_supplier ? ['warm', 'Срок поставки короткий'] : null,
  ].filter(Boolean) as [string, string][] : [];
  if (!t.items_total && !flags.length) return null;
  return (
    <div className="match-line">
      {!!t.items_total && (p > 0
        ? <span className="profit">Прибыль {fmtMoney(p)} сом</span>
        : pe > 0 ? <span className="profit est" title="По похожим позициям из прайсов — проверить">Прибыль ≈{fmtMoney(pe)}</span>
        : pp > 0 ? <span className="profit est" title="Лот закрыт частично: прибыль на позициях из прайсов, остальное докупить на стороне">Частично ≈{fmtMoney(pp)}</span> : null)}
      {!!t.items_total && (t.items_exact || t.items_possible)
        ? <span className="mcount" title="точно / похожих / всего позиций">✓ {t.items_exact}/{t.items_total}{t.items_possible ? ` · ~${t.items_possible}` : ''}</span> : null}
      {flags.map(([c, n]) => <span key={n} className={`flag ${c}`} title={n.startsWith('Опыт') ? fl?.experience || '' : ''}>{n}</span>)}
    </div>
  );
}

function Stat({ v, l, href, onClick }: { v: string | null; l: string; href?: string; onClick?: () => void }) {
  const body = <><b>{v ?? <Sk w={70} h={26} />}</b><span>{l}</span></>;
  if (href) return <a className="stat clickable" href={href} style={{ color: 'inherit', textDecoration: 'none' }}>{body}</a>;
  return <div className={`stat ${onClick ? 'clickable' : ''}`} onClick={onClick}>{body}</div>;
}
