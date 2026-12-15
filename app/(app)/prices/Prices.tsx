'use client';

import Link from 'next/link';
import { PageHead } from '@/components/ui';
import { useEffect, useState } from 'react';
import { fmtDateLong, fmtMoney } from '@/lib/fmt';
import type { Settings } from '@/lib/match';
import { FIT } from '@/lib/fit';
import { Sk } from '@/components/Skeleton';
import CostsForm from '@/components/CostsForm';
import NumInput from '@/components/NumInput';
import { clean } from '@/lib/costs';
import dynamic from 'next/dynamic';
const MapPrice = dynamic(() => import('./MapPrice'), { ssr: false });   // с разбором xlsx — грузится только при новом формате
import type { Generic, PriceRow } from '@/lib/priceParse';

type File = { shared?: boolean; is_shared?: boolean; supplier: string; file: string; rows: number; price_date: string | null; uploaded_by: string; uploaded_at: string; in_catalog: number };
type Info = { files: File[]; settings: Settings; catalog: number; matches: { tenders: number; with_exact: number; at: string | null }; fit: Record<string, number>;
  retail?: { host: string; name: string; items: number; updated_at: string }[] };
type Run = { tenders: number; catalog: number; notified: number; ms: number };

// Последний ответ держим в памяти вкладки: при возврате в раздел страница показывается сразу, а свежие данные подгружаются следом.
let lastInfo: Info | null = null;

// Прайсы поставщиков и настройки сверки.
export default function Prices() {
  const [info, setInfo] = useState<Info | null>(lastInfo);
  const [s, setS] = useState<Settings | null>(lastInfo?.settings ?? null);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ file: string; g: Generic }[]>([]);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ key: string; supplier: string; name: string; code: string; som: number; stock: string }[] | null>(null);
  async function search() {
    if (!q.trim()) return;
    const r = await fetch(`/api/catalog?q=${encodeURIComponent(q)}`);
    setFound(r.ok ? await r.json() : []);
  }
  const say = (m: string) => setLog((l) => [...l, m]);

  const load = () => fetch('/api/prices').then(async (r) => {
    if (r.status === 401) return void (location.href = '/login');
    const j = (await r.json()) as Info; lastInfo = j; setInfo(j); setS(j.settings);
  });
  useEffect(() => { load(); }, []);
  const runText = (r?: Run) => (r ? `Пересчитано тендеров: ${r.tenders}, позиций в каталоге: ${r.catalog}${r.notified ? `, отправлено в Telegram: ${r.notified}` : ''}.` : '');

  // Ответ сервера может быть не JSON (413 — слишком большой запрос, 504 — таймаут Vercel): тогда пишем понятную причину.
  async function post(body: unknown): Promise<{ ok: boolean; j: Record<string, any>; status: number }> {
    const r = await fetch('/api/prices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const text = await r.text();
    let j: Record<string, any> = {};
    try { j = JSON.parse(text); } catch {
      j = { error: r.status === 413 ? 'файл слишком большой для одной отправки' : r.status === 504 ? 'сервер не успел ответить (таймаут)' : `ответ сервера ${r.status}` };
    }
    return { ok: r.ok, j, status: r.status };
  }
  // Большой прайс отправляем частями по 2000 позиций: первая часть заменяет старый прайс поставщика, остальные добавляются,
  // пересчёт тендеров — после последней.
  async function send(file: string, p: { supplier: string; rows: PriceRow[]; date?: string; rate?: number }) {
    const N = 2000;
    let saved = 0;
    for (let i = 0; i < p.rows.length; i += N) {
      const last = i + N >= p.rows.length;
      if (p.rows.length > N) say(`${p.supplier}: отправляю ${Math.min(i + N, p.rows.length)} из ${p.rows.length}…`);
      const { ok, j } = await post({ supplier: p.supplier, file, date: p.date, rate: p.rate, rows: p.rows.slice(i, i + N), append: i > 0, recompute: last });
      if (!ok) { say(`${file}: ошибка — ${j.error || 'неизвестная'}. Прайс не загружен полностью, попробуйте ещё раз.`); return; }
      saved += j.saved || 0;
      if (last) say(`${p.supplier}: сохранено ${saved}. ${runText(j.run)}`);
    }
  }

  // Знакомые прайсы (VS Trade, Альянс, Al-Style) загружаются сразу, любой другой — после проверки колонок.
  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true); setLog([]);
    try {
      say(`Выбрано файлов: ${files.length} (${Array.from(files).map((f) => f.name).join(', ')})`);
      // После обновления сайта старая открытая страница не может подгрузить модуль чтения Excel — просим обновить страницу.
      const mod = await import('@/lib/priceParse').catch(() => null);
      if (!mod) { say('Не удалось загрузить модуль чтения Excel: сайт только что обновился. Обновите страницу (F5) и выберите файл ещё раз.'); return; }
      const { parseKnown, analyzePrice } = mod;
      const todo: { file: string; g: Generic }[] = [];
      for (const file of Array.from(files)) {
        try {
          if (!/\.(xlsx?|xlsm|csv|ods)$/i.test(file.name)) { say(`${file.name}: это не Excel/CSV — нужен файл .xls, .xlsx или .csv.`); continue; }
          if (!file.size) { say(`${file.name}: файл пустой.`); continue; }
          say(`${file.name}: читаю (${Math.round(file.size / 1024)} КБ)…`);
          const buf = await file.arrayBuffer();
          const p = parseKnown(buf, file.name);
          if (p) {
            if (!p.rows.length) { say(`${file.name}: похоже на прайс ${p.supplier}, но позиций с ценой не нашлось — возможно, поменялся формат файла.`); continue; }
            say(`${file.name}: это прайс ${p.supplier}, позиций ${p.rows.length}${p.rate ? `, курс ${p.rate}` : ''}${p.date ? `, от ${p.date}` : ''}. Загружаю…`);
            await send(file.name, p);
          } else {
            todo.push({ file: file.name, g: analyzePrice(buf, file.name) });
            say(`${file.name}: новый формат — проверьте колонки ниже и нажмите «Загрузить».`);
          }
        } catch (e) { say(`${file.name}: не получилось прочитать — ${(e as Error).message}`); }
      }
      setPending(todo);
      await load();
    } catch (e) {
      say(`Ошибка: ${(e as Error).message}. Обновите страницу и попробуйте ещё раз.`);
    } finally { setBusy(false); }
  }
  async function saveMapped(file: string, p: { supplier: string; rows: PriceRow[]; date: string }) {
    setBusy(true);
    try {
      say(`${file}: загружаю ${p.rows.length} позиций как «${p.supplier}»…`);
      await send(file, p);
      setPending((x) => x.filter((y) => y.file !== file));
      await load();
    } catch (e) { say(`${file}: ошибка — ${(e as Error).message}`); } finally { setBusy(false); }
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

  const rate = (k: string) => s?.rates[k] ?? 90;
  const setRate = (k: string, v: string) => s && setS({ ...s, rates: { ...s.rates, [k]: Number(v) } });

  return (
    <div className="pg">
      <PageHead title="Мои прайсы" sub="Ваши прайсы поставщиков: с ними сверяются все открытые тендеры. Их видите только вы." />

      <section className="panel">
        <h2>Что получилось</h2>
        {!info && <div className="tabs">{Array.from({ length: 7 }, (_, i) => <div key={i} className="tab"><Sk w={40} h={22} /><Sk w={80} h={12} /></div>)}</div>}
        {info && !info.catalog && <p className="muted" style={{ margin: 0 }}>Прайсы ещё не загружены, поэтому тендеры не с чем сверять. Загрузите файлы ниже.</p>}
        {info && !!info.catalog && (
          <>
            <div className="tabs">
              {(['fit', 'retail', 'maybe', 'partial', 'look', 'over', 'few', 'none', 'empty', 'nodata'] as const).map((k) => (
                <Link key={k} className="tab" href={`/fit?tab=${k}`} title={k === 'nodata' ? 'Подробности по тендеру ещё не собраны' : FIT[k].hint}>
                  <b>{info.fit[k] || 0}</b><span>{k === 'nodata' ? 'Нет данных' : FIT[k].name}</span>
                </Link>
              ))}
            </div>
            <p className="muted small" style={{ margin: 0 }}>
              Это открытые тендеры на товары. Нажмите на число, и откроется список с причиной по каждому тендеру.
              {info.matches.at ? ` Последний пересчёт: ${fmtDateLong(info.matches.at)}.` : ''}
            </p>
          </>
        )}
      </section>

      <section className="panel">
        <h2>Загруженные прайсы</h2>
        <label className="drop">
          <input type="file" multiple accept=".xls,.xlsx,.xlsm,.csv,.ods,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" style={{ display: 'none' }} disabled={busy} onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
          {busy ? 'Работаю…' : 'Загрузить прайсы: Excel или CSV любого поставщика, можно несколько файлов сразу'}
        </label>
        {!!log.length && <div className="note-box">{log.map((l, i) => <div key={i}>{l}</div>)}</div>}
        {pending.map((x) => (
          <MapPrice key={x.file} file={x.file} g={x.g} busy={busy} onSave={(p) => saveMapped(x.file, p)} onCancel={() => setPending((y) => y.filter((z) => z.file !== x.file))} />
        ))}
        <table>
          <thead><tr><th>Поставщик</th><th>Файл</th><th>Позиций</th><th>Прайс на</th><th>Загрузил</th><th /></tr></thead>
          <tbody>
            {info?.files.map((f) => (
              <tr key={f.supplier}>
                <td><b>{f.supplier}</b>{(f.shared || f.is_shared) && <span className="muted small" title="Этот прайс видят все участники команды, если у них нет своего прайса этого поставщика"> · общий</span>}</td>
                <td className="small">{f.file}</td><td>{f.in_catalog}</td><td>{f.price_date || '—'}</td>
                <td className="small">{f.uploaded_by}, {fmtDateLong(f.uploaded_at)}</td>
                <td>{f.shared ? <span className="muted small">для всей команды</span> : <button className="link" onClick={() => remove(f.supplier)}>Удалить</button>}</td>
              </tr>
            ))}
            {!info && [0, 1, 2].map((i) => <tr key={i}><td colSpan={6}><Sk h={16} /></td></tr>)}
            {info && !info.files.length && <tr><td colSpan={6} className="muted">Прайсы ещё не загружены.</td></tr>}
          </tbody>
        </table>
        <div className="explain">
          <b>Где это хранится и как работает</b>
          <ol>
            <li>Подходит прайс любого поставщика в Excel или CSV. Знакомые форматы (VS Trade, Альянс, Al-Style) разбираются сразу, в остальных сайт сам находит колонки с названием, кодом, ценой и наличием и показывает предпросмотр, чтобы вы проверили.</li>
            <li>Файл читается прямо в вашем браузере. На сайт уходят только позиции: название, код, цена, валюта, наличие. Сам файл нигде не хранится.</li>
            <li>Прайсы, курсы, наценка и порог — ваши личные: другие пользователи их не видят, у каждого своя сверка. Новый файл того же поставщика полностью заменяет старый.</li>
            <li>Каждый открытый тендер сверяется с прайсами: позиции из ТЗ ищутся по модели или артикулу, а если их нет, то по похожим характеристикам.</li>
            <li>Сверка запускается после каждой загрузки прайса и после каждого сбора тендеров (5 раз в день). Результат виден в разделе «Подходящие» и в карточке тендера.</li>
          </ol>
        </div>
      </section>

      <section className="panel">
        <h2>Розничные цены магазинов</h2>
        <p className="muted small" style={{ margin: 0 }}>
          Когда товара нет в дилерских прайсах, сайт смотрит витринные цены магазинов Бишкека (раз в день, только товары в наличии).
          Такие тендеры попадают в «Подходящие» на вкладку «По рознице». Цена там розничная: если тендер сходится, напишите магазину и спросите оптовую — прибыль обычно будет выше.
          Дилерский прайс всегда важнее: розница берётся, только если у поставщиков такого товара нет.
        </p>
        <table>
          <thead><tr><th>Магазин</th><th>Товаров в наличии</th><th>Обновлено</th></tr></thead>
          <tbody>
            {info?.retail?.map((r) => (
              <tr key={r.host}><td><a href={`https://${r.host}`} target="_blank" rel="noreferrer"><b>{r.name}</b></a> <span className="muted small">{r.host}</span></td>
                <td>{r.items}</td><td className="small">{fmtDateLong(r.updated_at)}</td></tr>
            ))}
            {info && !info.retail?.length && <tr><td colSpan={3} className="muted">Цены магазинов ещё не собраны — появятся после ближайшего сбора (рано утром).</td></tr>}
          </tbody>
        </table>
        {s && (
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={s.retail !== false} onChange={(e) => setS({ ...s, retail: e.target.checked })} />
            Учитывать розничные цены магазинов в сверке (после изменения нажмите «Сохранить и пересчитать» ниже)
          </label>
        )}
      </section>

      <section className="panel">
        <h2>Что есть в прайсах</h2>
        <div style={{ display: 'flex', gap: 8 }}>
          <input className="inp" placeholder="Модель, артикул или слова: MF3010, монитор 27, CE285A…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} />
          <button className="btn" onClick={search}>Найти</button>
        </div>
        {found && (
          <table className="rows">
            <thead><tr><th>Поставщик</th><th>Товар</th><th>Код</th><th>Наличие</th><th>Цена, сом</th></tr></thead>
            <tbody>
              {found.map((x) => <tr key={x.key}><td>{x.supplier}</td><td>{x.name}</td><td className="small">{x.code}</td><td>{x.stock || '—'}</td><td className="nowrap"><b>{fmtMoney(x.som)}</b></td></tr>)}
              {!found.length && <tr><td colSpan={5} className="muted">Ничего не нашлось.</td></tr>}
            </tbody>
          </table>
        )}
        {info && <p className="muted small" style={{ margin: 0 }}>Всего в прайсах {info.catalog} позиций.</p>}
      </section>

      {s && (
        <section className="panel">
          <h2 style={{ margin: 0 }}>Настройки расчёта</h2>
          <div className="form-grid">
            <label>Курс USD → сом<NumInput step="0.01" value={Number(rate('*'))} onChange={(n) => setRate('*', String(n))} /></label>
            <label>Курс тенге → сом<NumInput step="0.001" value={s.kzt} onChange={(n) => setS({ ...s, kzt: n })} /></label>
            <label>Наценка для оценки прибыли в списках, %<NumInput value={Math.round(s.markups[0] * 100)} onChange={(n) => setS({ ...s, markups: [n / 100, s.markups[1]] })} /></label>
            <label>Прибыль от, сом (для «Подходящих»)<NumInput value={s.minProfit} onChange={(n) => setS({ ...s, minProfit: n })} /></label>
            <label>ГОПП деньгами: рабочих дней до подачи<NumInput value={s.goppDays} onChange={(n) => setS({ ...s, goppDays: n })} /></label>
          </div>
          <h3 className="sub-h">Доп. расходы и налог</h3>
          <p className="muted small" style={{ margin: 0 }}>Прибыль = цена подачи − закупка − доп. расходы − налог. В калькуляторе лота их можно поменять для конкретного тендера.</p>
          <CostsForm c={clean(s.costs)} onChange={(costs) => setS({ ...s, costs })} />
          <p className="muted small" style={{ margin: 0 }}>
            В списках чистая прибыль оценивается при наценке {Math.round(s.markups[0] * 100)}% на закупку и только если такая подача укладывается в сумму лота. На странице тендера наценку считаете сами в калькуляторе лота.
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
