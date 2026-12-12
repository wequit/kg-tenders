'use client';

import { useEffect, useState } from 'react';
import { fmtDateLong, fmtMoney } from '@/lib/fmt';
import type { Settings } from '@/lib/match';

type File = { supplier: string; file: string; rows: number; price_date: string | null; uploaded_by: string; uploaded_at: string; in_catalog: number };
type Info = { files: File[]; settings: Settings; catalog: number; matches: { tenders: number; with_exact: number; at: string | null } };
type Run = { tenders: number; catalog: number; notified: number; ms: number };

// Прайсы поставщиков и настройки сверки.
export default function Prices() {
  const [info, setInfo] = useState<Info | null>(null);
  const [s, setS] = useState<Settings | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const say = (m: string) => setLog((l) => [...l, m]);

  const load = () => fetch('/api/prices').then(async (r) => {
    if (r.status === 401) return void (location.href = '/login');
    const j = (await r.json()) as Info; setInfo(j); setS(j.settings);
  });
  useEffect(() => { load(); }, []);
  const runText = (r?: Run) => (r ? `Пересчитано тендеров: ${r.tenders}, позиций в каталоге: ${r.catalog}${r.notified ? `, отправлено в Telegram: ${r.notified}` : ''}.` : '');

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true); setLog([]);
    const { parsePrice } = await import('@/lib/priceParse');
    for (const file of Array.from(files)) {
      try {
        say(`${file.name}: читаю…`);
        const p = parsePrice(await file.arrayBuffer(), file.name);
        say(`${file.name}: это прайс ${p.supplier}, позиций ${p.rows.length}${p.rate ? `, курс ${p.rate}` : ''}${p.date ? `, от ${p.date}` : ''}. Загружаю…`);
        const r = await fetch('/api/prices', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ supplier: p.supplier, file: file.name, date: p.date, rate: p.rate, rows: p.rows }) });
        const j = await r.json();
        say(r.ok ? `${p.supplier}: сохранено ${j.saved}. ${runText(j.run)}` : `${file.name}: ошибка — ${j.error || r.status}`);
      } catch (e) { say(`${file.name}: ${(e as Error).message}`); }
    }
    await load(); setBusy(false);
  }

  async function save() {
    if (!s) return;
    setBusy(true); setLog(['Сохраняю и пересчитываю…']);
    const r = await fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s) });
    const j = await r.json();
    setLog([r.ok ? `Сохранено. ${runText(j.run)}` : `Ошибка: ${j.error || r.status}`]);
    await load(); setBusy(false);
  }
  async function rerun() {
    setBusy(true); setLog(['Пересчитываю…']);
    const r = await fetch('/api/match', { method: 'POST' });
    setLog([r.ok ? runText(await r.json()) : `Ошибка ${r.status}`]); await load(); setBusy(false);
  }
  async function remove(supplier: string) {
    if (!confirm(`Удалить прайс ${supplier}?`)) return;
    setBusy(true); await fetch(`/api/prices?supplier=${encodeURIComponent(supplier)}`, { method: 'DELETE' }); await load(); setBusy(false);
  }

  const rate = (k: string) => s?.rates[k] ?? s?.rates['*'] ?? '';
  const setRate = (k: string, v: string) => s && setS({ ...s, rates: { ...s.rates, [k]: Number(v) } });

  return (
    <div className="prices-page">
      <section className="panel">
        <h1 style={{ margin: 0 }}>Прайсы поставщиков</h1>
        <p className="muted" style={{ margin: 0 }}>
          Загрузите файлы как есть: VS Trade (DEALER_PRICE.xlsx), Альянс (price.xls), Al-Style (Прайс лист….xlsx). Поставщик определяется по содержимому.
          Новый прайс заменяет старый того же поставщика, после загрузки все открытые тендеры пересчитываются.
        </p>
        <label className="drop">
          <input type="file" multiple accept=".xls,.xlsx" style={{ display: 'none' }} disabled={busy} onChange={(e) => upload(e.target.files)} />
          {busy ? 'Работаю…' : 'Выбрать файлы прайсов (можно сразу все три)'}
        </label>
        {!!log.length && <div className="note-box">{log.map((l, i) => <div key={i}>{l}</div>)}</div>}
        <table>
          <thead><tr><th>Поставщик</th><th>Файл</th><th>Позиций</th><th>Прайс на</th><th>Загрузил</th><th /></tr></thead>
          <tbody>
            {info?.files.map((f) => (
              <tr key={f.supplier}>
                <td><b>{f.supplier}</b></td><td className="small">{f.file}</td><td>{f.in_catalog}</td><td>{f.price_date || '—'}</td>
                <td className="small">{f.uploaded_by}, {fmtDateLong(f.uploaded_at)}</td>
                <td><button className="link" onClick={() => remove(f.supplier)}>Удалить</button></td>
              </tr>
            ))}
            {info && !info.files.length && <tr><td colSpan={6} className="muted">Прайсы ещё не загружены.</td></tr>}
          </tbody>
        </table>
        {info && <p className="muted small" style={{ margin: 0 }}>
          В каталоге {info.catalog} позиций. Сверено тендеров: {info.matches.tenders}, из них с точными совпадениями: {info.matches.with_exact}
          {info.matches.at ? ` (пересчёт ${fmtDateLong(info.matches.at)})` : ''}.
        </p>}
      </section>

      {s && (
        <section className="panel">
          <h2 style={{ margin: 0 }}>Настройки расчёта</h2>
          <div className="form-grid">
            <label>Курс USD → сом, VS Trade<input type="number" step="0.01" value={rate('VS Trade')} onChange={(e) => setRate('VS Trade', e.target.value)} /></label>
            <label>Курс USD → сом, Альянс<input type="number" step="0.01" value={rate('Альянс')} onChange={(e) => setRate('Альянс', e.target.value)} /></label>
            <label>Курс тенге → сом<input type="number" step="0.001" value={s.kzt} onChange={(e) => setS({ ...s, kzt: Number(e.target.value) })} /></label>
            <label>Наценка 1, %<input type="number" value={Math.round(s.markups[0] * 100)} onChange={(e) => setS({ ...s, markups: [Number(e.target.value) / 100, s.markups[1]] })} /></label>
            <label>Наценка 2, %<input type="number" value={Math.round(s.markups[1] * 100)} onChange={(e) => setS({ ...s, markups: [s.markups[0], Number(e.target.value) / 100] })} /></label>
            <label>Прибыль от, сом (фильтр и Telegram)<input type="number" value={s.minProfit} onChange={(e) => setS({ ...s, minProfit: Number(e.target.value) })} /></label>
            <label>ГОПП деньгами: рабочих дней до подачи<input type="number" value={s.goppDays} onChange={(e) => setS({ ...s, goppDays: Number(e.target.value) })} /></label>
          </div>
          <label className="check" style={{ fontSize: 14 }}>
            <input type="checkbox" checked={s.notify} onChange={(e) => setS({ ...s, notify: e.target.checked })} />
            Присылать в Telegram новые тендеры с прибылью от {fmtMoney(s.minProfit)} сом (всем подтверждённым участникам)
          </label>
          <p className="muted small" style={{ margin: 0 }}>
            Прибыль считается при наценке {Math.round(s.markups[0] * 100)}% и только если такая подача укладывается в сумму лота.
          </p>
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn primary" disabled={busy} onClick={save}>Сохранить и пересчитать</button>
            <button className="btn" disabled={busy} onClick={rerun}>Пересчитать сейчас</button>
          </div>
        </section>
      )}
    </div>
  );
}
