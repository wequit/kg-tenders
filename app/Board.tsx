'use client';

import { useEffect, useMemo, useState } from 'react';

type Tender = {
  id: string; source: string; number: string; title: string; org: string; kind: string | null; method: string | null;
  category: string | null; region: string | null; amount: number | null; published_at: string | null; deadline: string | null;
  url: string; first_seen: string; status: string; assignee: string | null; note: string | null;
  updated_by: string | null; updated_at: string | null;
};

const SOURCES: Record<string, string> = {
  gov: 'zakupki.gov.kg', okmot: 'zakupki.okmot.kg', goszakupki: 'goszakupki.okmot.kg', 'tenders.kg': 'tenders.kg',
};
const STATUSES: Record<string, string> = {
  new: 'Новый', watch: 'Смотрим', take: 'Берём', submitted: 'Подали', reject: 'Отказ',
};
// Готовые наборы слов под ассортимент поставщиков. Ищется по названию закупки и категории.
const PRESETS: Record<string, string> = {
  '': 'Все тендеры',
  it: 'компьютер ноутбук моноблок монитор принтер мфу сканер картридж тонер оргтехник ибп сервер проектор плоттер ssd процессор комплектующ клавиатур мыш планшет интерактив',
  net: 'коммутатор маршрутизатор роутер wi-fi сетев витая скс патч кабель ip-телефон телефон',
  cctv: 'видеонаблюд камер видеорегистратор домофон скуд сигнализац',
  power: 'ибп стабилизатор аккумулятор',
};
const PRESET_NAMES: Record<string, string> = { '': 'Все', it: 'Оргтехника и ПК', net: 'Сеть и связь', cctv: 'Видеонаблюдение', power: 'ИБП и питание' };

const fmtMoney = (v: number | null) => (v == null ? '—' : v.toLocaleString('ru-RU', { maximumFractionDigits: 0 }));
const fmtDate = (s: string | null) =>
  s ? new Date(s).toLocaleString('ru-RU', { timeZone: 'Asia/Bishkek', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
const daysLeft = (s: string | null) => (s ? (Date.parse(s) - Date.now()) / 864e5 : 0);
const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е');

export default function Board({ user, isAdmin }: { user: string; isAdmin: boolean }) {
  const [data, setData] = useState<Tender[]>([]);
  const [runs, setRuns] = useState<Record<string, { at: string; open?: number; error?: string }>>({});
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [preset, setPreset] = useState('it');
  const [sources, setSources] = useState<string[]>(Object.keys(SOURCES));
  const [kind, setKind] = useState('Товары');
  const [minSum, setMinSum] = useState('600000');
  const [maxSum, setMaxSum] = useState('');
  const [minDays, setMinDays] = useState('1');
  const [status, setStatus] = useState('active');
  const [onlyNew, setOnlyNew] = useState(false);
  const [mine, setMine] = useState(false);

  useEffect(() => {
    fetch('/api/tenders').then(async (r) => {
      if (r.status === 401) return void (location.href = '/login');
      const j = await r.json();
      setData(j.tenders);
      setRuns(j.sources || {});
      setLoading(false);
    });
  }, []);

  const rows = useMemo(() => {
    const words = [...norm(q).split(/[\s,]+/), ...(q ? [] : norm(PRESETS[preset]).split(/\s+/))].filter(Boolean);
    const lo = parseFloat(minSum) || 0, hi = parseFloat(maxSum) || Infinity, dmin = parseFloat(minDays) || 0;
    const dayAgo = Date.now() - 864e5;
    return data.filter((t) => {
      if (!sources.includes(t.source)) return false;
      if (kind && t.kind && t.kind !== kind) return false;
      // у tenders.kg суммы нет — не отсекаем по сумме
      if (t.amount != null && (t.amount < lo || t.amount > hi)) return false;
      if (daysLeft(t.deadline) < dmin) return false;
      if (status === 'active' && t.status === 'reject') return false;
      if (status !== 'active' && status !== 'all' && t.status !== status) return false;
      if (onlyNew && Date.parse(t.first_seen) < dayAgo) return false;
      if (mine && t.assignee !== user) return false;
      if (words.length) {
        const hay = norm(`${t.title} ${t.category ?? ''} ${t.org} ${t.number}`);
        if (!words.some((w) => hay.includes(w))) return false;
      }
      return true;
    });
  }, [data, q, preset, sources, kind, minSum, maxSum, minDays, status, onlyNew, mine, user]);

  async function mark(id: string, patch: Partial<Pick<Tender, 'status' | 'assignee' | 'note'>>) {
    setData((d) => d.map((t) => (t.id === id ? { ...t, ...patch, updated_by: user } : t)));
    await fetch('/api/mark', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...patch }) });
  }

  const bySource = useMemo(() => {
    const c: Record<string, number> = {};
    data.forEach((t) => (c[t.source] = (c[t.source] || 0) + 1));
    return c;
  }, [data]);

  return (
    <main>
      <header>
        <h1>Тендеры КР</h1>
        <span className="muted">
          {loading ? 'Загрузка…' : `Открытых в базе: ${data.length}. Показано: ${rows.length}.`}
          {Object.entries(runs).map(([k, r]) => (
            <span key={k} className={r.error ? 'warn' : ''} title={r.error}> · {k}: {r.error ? 'ошибка' : r.open} ({fmtDate(r.at)})</span>
          ))}
        </span>
        <span className="user">
          {isAdmin && <a href="/team">Команда</a>} {user}
          <form method="post" action="/api/logout" style={{ display: 'inline' }}><button className="link">Выйти</button></form>
        </span>
      </header>

      <section className="filters">
        <input className="q" placeholder="Поиск: слова через пробел (любое из них)" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="chips">
          {Object.keys(PRESETS).map((p) => (
            <button key={p} className={preset === p && !q ? 'on' : ''} onClick={() => { setPreset(p); setQ(''); }} title={PRESETS[p]}>
              {PRESET_NAMES[p]}
            </button>
          ))}
        </div>
        <div className="row">
          {Object.entries(SOURCES).map(([k, v]) => (
            <label key={k} className="chk">
              <input type="checkbox" checked={sources.includes(k)}
                onChange={(e) => setSources((s) => (e.target.checked ? [...s, k] : s.filter((x) => x !== k)))} />
              {v} <span className="muted">{bySource[k] ?? 0}</span>
            </label>
          ))}
        </div>
        <div className="row">
          <label>Вид
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">Все</option><option>Товары</option><option>Услуги</option><option>Работы</option>
            </select>
          </label>
          <label>Сумма от <input type="number" value={minSum} onChange={(e) => setMinSum(e.target.value)} /></label>
          <label>до <input type="number" value={maxSum} onChange={(e) => setMaxSum(e.target.value)} /></label>
          <label>Дней до срока от <input type="number" value={minDays} onChange={(e) => setMinDays(e.target.value)} /></label>
          <label>Статус
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="active">Все, кроме отказов</option>
              <option value="all">Все</option>
              {Object.entries(STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="chk"><input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} />Новые за сутки</label>
          <label className="chk"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />Мои</label>
        </div>
      </section>

      <table>
        <thead>
          <tr>
            <th>Закупка</th><th>Заказчик</th><th className="r">Сумма, сом</th><th>Срок подачи</th><th>Статус</th><th>Кто взял</th><th>Комментарий</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 500).map((t) => {
            const d = daysLeft(t.deadline);
            return (
              <tr key={t.id} className={`st-${t.status}`}>
                <td>
                  <a href={t.url} target="_blank" rel="noreferrer">{t.title}</a>
                  <div className="muted small">{SOURCES[t.source]} · {t.number}{t.method ? ` · ${t.method}` : ''}{t.category ? ` · ${t.category}` : ''}{t.region ? ` · ${t.region}` : ''}</div>
                </td>
                <td className="small">{t.org}</td>
                <td className="r">{fmtMoney(t.amount)}</td>
                <td className={d < 2 ? 'warn' : ''}>{fmtDate(t.deadline)}<div className="muted small">{d < 1 ? 'сегодня' : `${Math.floor(d)} дн.`}</div></td>
                <td>
                  <select value={t.status} onChange={(e) => mark(t.id, { status: e.target.value })}>
                    {Object.entries(STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </td>
                <td>
                  {t.assignee
                    ? <button className="link" onClick={() => mark(t.id, { assignee: t.assignee === user ? null : user })}>{t.assignee}</button>
                    : <button className="link" onClick={() => mark(t.id, { assignee: user })}>Взять</button>}
                </td>
                <td>
                  <input className="note" defaultValue={t.note ?? ''} placeholder="…"
                    onBlur={(e) => e.target.value !== (t.note ?? '') && mark(t.id, { note: e.target.value })} />
                  {t.updated_by && <div className="muted small">{t.updated_by}</div>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length > 500 && <p className="muted">Показаны первые 500. Сузьте фильтры.</p>}
    </main>
  );
}
