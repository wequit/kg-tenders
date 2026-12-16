'use client';

import Link from 'next/link';
import { useState } from 'react';
import { fmtMoney } from '@/lib/fmt';
import { usable, type TenderResult, type LotResult, type ItemMatch } from '@/lib/match';
import { bidAtMarkup, breakdown, clean, type Costs } from '@/lib/costs';
import type { LotHint } from '@/lib/history';
import NumInput from '@/components/NumInput';
import { createContext, useContext, useEffect, useRef } from 'react';

const CostsCtx = createContext<Costs>(clean());
export type SavedCalc = { bid: number; extra_fix: number; tax_pct: number };
// Сохранённые расчёты этого тендера: ключ — лот («2») или его закрытая часть («2:part»).
const SaveCtx = createContext<{ id: string; saved: Record<string, SavedCalc> }>({ id: '', saved: {} });

const STATUS: Record<ItemMatch['status'], string> = {
  exact: 'Точное совпадение', spec: 'Подходит по характеристикам', pick: 'Выбрано вручную', possible: 'Возможные совпадения', none: 'Нет в прайсах', absent: 'Отмечено: нет у поставщиков',
};

// Сверка лотов с прайсами: себестоимость, подача с наценкой, прибыль; выбор совпадения вручную.
export default function MatchPanel({ id, initial, catalog, costs, hints, saved = {} }: { id: string; initial: TenderResult; catalog: number; costs?: Costs; hints?: LotHint[]; saved?: Record<string, SavedCalc> }) {
  const [r, setR] = useState(initial);
  const [busy, setBusy] = useState(false);
  async function pick(lot: number, item: number, key: string | null) {
    setBusy(true);
    const res = await fetch('/api/pick', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, lot, item, key }) });
    if (res.ok) setR((await res.json()).result);
    setBusy(false);
  }
  if (!catalog) return <div className="note-box">Прайсы ещё не загружены. Загрузите их на странице <Link href="/prices">«Прайсы»</Link>, и здесь появится расчёт.</div>;
  const f = r.flags;
  return (
    <CostsCtx.Provider value={clean(costs)}>
    <SaveCtx.Provider value={{ id, saved }}>
    <div style={{ opacity: busy ? 0.6 : 1 }}>
      <div className="match-line" style={{ marginBottom: 12 }}>
        {r.profit > 0 && <span className="profit" title="Оценка при наценке из настроек — точнее в калькуляторе лота">Прибыль ≈{fmtMoney(r.profit)} сом</span>}
        {r.profit <= 0 && r.profit_est > 0 && <span className="profit est">Прибыль ≈{fmtMoney(r.profit_est)} сом по похожим</span>}
        {r.profit <= 0 && r.profit_est <= 0 && r.profit_part > 0 && <span className="profit est" title="Часть позиций из прайсов, остальное докупить на стороне">Частично: прибыль ≈{fmtMoney(r.profit_part)} сом по закрытой части</span>}
        <span className="mcount">Точно {r.items_exact} из {r.items_total}{r.items_possible ? `, похожих ${r.items_possible}` : ''}</span>
        {f.gopp === 'money' && <span className={`flag ${f.gopp_urgent || f.gopp_today ? 'hot' : 'warm'}`}>ГОПП деньгами{f.gopp_today ? ' · перевести сегодня до 18:00' : f.workdays != null ? ` · до подачи ${f.workdays} раб. дн.` : ''}</span>}
        {f.gopp === 'declaration' && <span className="flag ok" title={f.gopp_text || ''}>ГОПП декларацией</span>}
        {f.gopp === 'none' && <span className="flag ok">ГОПП: нет</span>}
        {!f.gopp && <span className="flag gray" title="На портале поля нет, и в тексте объявления и ТЗ ГОПП не нашёлся. Проверьте приглашение (PDF) сами">ГОПП: не указан</span>}
        {f.sample && <span className="flag warm">Упоминается образец</span>}
        {f.slow_supplier && <span className="flag warm">Срок поставки короче, чем везёт поставщик</span>}
      </div>
      {r.lots.map((l) => <Lot key={l.lot} l={l} pick={pick} hint={hints?.find((h) => h.lot === l.lot)} />)}
      <button className="btn sm" onClick={() => exportCsv(id, r)}>Скачать расчёт в Excel (CSV)</button>
    </div>
    </SaveCtx.Provider>
    </CostsCtx.Provider>
  );
}

function Lot({ l, pick, hint }: { l: LotResult; pick: (lot: number, item: number, key: string | null) => void; hint?: LotHint }) {
  const cost = l.cost ?? l.cost_est;
  const est = l.cost == null;
  return (
    <div className="mt-lot">
      <div className="mt-head">
        <span className="lot-no">{l.number || `Лот ${l.lot + 1}`}</span><b>{l.name}</b>
        <span className="sp">{l.limit != null ? `лимит ${fmtMoney(l.limit)} сом` : ''}</span>
      </div>
      {cost != null && cost > 0 ? (
        <>
          <div className="mt-calc">
            <div><span>Себестоимость{est ? ' (по похожим)' : ''}</span><b>{est ? '≈' : ''}{fmtMoney(cost)}</b></div>
            {l.limit != null && <div><span>Запас до лимита</span><b className={l.limit - cost > 0 ? 'good' : 'bad'}>{fmtMoney(l.limit - cost)}</b></div>}
            <div><span>Поставщики</span><b style={{ fontSize: 13 }}>{l.suppliers.join(', ') || '—'}</b>{l.lead_days > 1 && <small className="muted">доставка до {l.lead_days} дн.</small>}</div>
          </div>
          {l.retail && <p className="small" style={{ margin: '6px 0' }}><span className="flag warm">По розничным ценам</span> Часть позиций — с витрины магазина (не дилерский прайс).
            Себестоимость завышена: спросите у магазина оптовую цену, прибыль будет выше.</p>}
          <Calc skey={String(l.lot)} cost={cost} limit={l.limit} markup={l.bids[0]?.markup ?? 0.1} hint={hint} />
        </>
      ) : l.covered > 0 ? <Part l={l} /> : <p className="muted small">Ни одна позиция лота пока не закрыта прайсами. Выберите совпадения вручную или отметьте «нет у поставщиков».</p>}
      {!!l.items.length && (
        <table className="mt-items">
          <thead><tr><th>Товар из ТЗ</th><th>Кол-во</th><th>Лимит/ед.</th><th style={{ width: '40%' }}>Из прайса</th><th>Цена/ед.</th><th>Сумма</th></tr></thead>
          <tbody>{l.items.map((it, i) => <ItemRow key={i} it={it} onPick={(k) => pick(l.lot, i, k)} />)}</tbody>
        </table>
      )}
    </div>
  );
}

// Лот закрыт не целиком: что есть в прайсах (можно у разных поставщиков) и что докупать на стороне.
function Part({ l }: { l: LotResult }) {
  return (
    <div className="mt-part">
      <div className="mt-part-head">
        <span className={`flag ${l.part_profit > 0 ? 'ok' : 'warm'}`}>Подходит частично: закрыто {l.covered} из {l.total} позиций</span>
        {l.suppliers.length > 1 && <span className="muted small">поставщики: {l.suppliers.join(' + ')}</span>}
      </div>
      <div className="mt-calc">
        <div><span>Себестоимость закрытых</span><b>{fmtMoney(l.part_cost)}</b></div>
        {l.part_limit != null && <div><span>Заказчик заложил на них</span><b>{fmtMoney(l.part_limit)}</b></div>}
        <div><span>Докупить на стороне</span><b>{l.total - l.covered} поз.</b>
          <small className="muted">{l.rest_est != null ? `≈${fmtMoney(l.rest_est)} по ценам заказчика` : l.rest_budget != null ? `в лимите остаётся ${fmtMoney(l.rest_budget)}` : 'цены позиций не указаны'}</small></div>
      </div>
      <Calc skey={`${l.lot}:part`} cost={l.part_cost} limit={l.part_limit ?? (l.limit != null ? l.limit - (l.rest_est ?? 0) : null)} markup={l.bids[0]?.markup ?? 0.1}
        label={l.part_limit != null ? 'доля лимита на закрытые позиции' : l.rest_est != null ? 'лимит за вычетом недостающих' : 'лимит лота'} />
      {!!l.rest_items.length && <p className="small muted" style={{ margin: '6px 0 0' }}>Нет в прайсах — докупить: {l.rest_items.join('; ')}{l.total - l.covered > l.rest_items.length ? '…' : ''}</p>}
    </div>
  );
}

// Расчёт по позициям для Excel: CSV с «;» и BOM, чтобы Excel сразу открыл кириллицу по колонкам.
function exportCsv(id: string, r: TenderResult) {
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Лот', 'Товар из ТЗ', 'Кол-во', 'Ед.', 'Лимит/ед.', 'Статус', 'Поставщик', 'Позиция из прайса', 'Цена/ед.', 'Сумма']];
  for (const l of r.lots) for (const it of l.items) {
    const c = it.chosen || it.cands.find(usable);
    rows.push([l.number || `Лот ${l.lot + 1}`, it.text.slice(0, 300), String(it.qty), it.unit || '', it.limit != null ? String(Math.round(it.limit)) : '',
      it.chosen ? STATUS[it.status] : it.status === 'possible' ? 'похожее, проверить' : 'докупить на стороне',
      c?.supplier || '', c?.name || '', c ? String(c.som) : '', c ? String(Math.round(c.som * it.qty)) : '']);
    for (const k of it.kit || []) rows.push(['', `  — ${k.part}: ${k.text.slice(0, 200)}`, String(Math.round(it.qty * (k.qty ?? 1) * 100) / 100), '', '',
      k.c ? (k.est ? 'часть, похожее — проверить' : 'часть комплекта') : 'докупить на стороне',
      k.c?.supplier || '', k.c?.name || '', k.c ? String(k.c.som) : '', k.c ? String(Math.round(k.c.som * it.qty * (k.qty ?? 1))) : '']);
  }
  const csv = '\ufeff' + rows.map((x) => x.map(q).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `расчёт-${id.replace(/[^\w-]+/g, '_')}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// Калькулятор подачи: цена подачи = (закупка + доп. расходы) × (1 + наценка), плюс налог сверху.
// Чистая прибыль = подача − закупка − доп. расходы − налог (= наценка от себестоимости).
// Доп. расходы и налог берутся из настроек, для этого лота их можно поменять (не сохраняется).
function Calc({ skey, cost, limit, markup, label, hint }: { skey: string; cost: number; limit: number | null; markup: number; label?: string; hint?: LotHint }) {
  const base = useContext(CostsCtx);
  const { id, saved } = useContext(SaveCtx);
  const sv = saved[skey];
  const [c, setC] = useState<Costs>(sv ? { extra_fix: sv.extra_fix, tax_pct: sv.tax_pct } : base);
  const [bid, setBid] = useState(String(sv?.bid || Math.round(bidAtMarkup(cost, markup, base))));
  const [pct, setPct] = useState(String(sv?.bid && cost > 0 ? Math.round((sv.bid * (1 - sv.tax_pct / 100) / (cost + sv.extra_fix) - 1) * 1000) / 10 : Math.round(markup * 1000) / 10));
  const [state, setState] = useState<'' | 'saving' | 'saved'>(sv ? 'saved' : '');
  // Сохраняем расчёт через полсекунды после последнего изменения.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!id) return;
    setState('saving');
    const t = setTimeout(async () => {
      const r = await fetch('/api/calc', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, k: skey, data: { bid: Number(bid) || 0, extra_fix: c.extra_fix, tax_pct: c.tax_pct } }) }).catch(() => null);
      setState(r?.ok ? 'saved' : '');
    }, 600);
    return () => clearTimeout(t);
  }, [bid, c.extra_fix, c.tax_pct]); // eslint-disable-line react-hooks/exhaustive-deps
  const b = Number(bid.replace(/\s/g, '')) || 0;
  const x = breakdown(b, cost, c);
  const over = limit != null && b > limit;
  const fromPct = (v: string, cc: Costs = c) => { setPct(v); const p = Number(v.replace(',', '.')); if (!isNaN(p)) setBid(String(Math.round(bidAtMarkup(cost, p / 100, cc)))); };
  const fromBid = (v: string) => { setBid(v); const n = Number(v.replace(/\s/g, '')); if (n > 0 && cost > 0) setPct(String(Math.round((n * (1 - c.tax_pct / 100) / (cost + c.extra_fix) - 1) * 1000) / 10)); };
  // Доп. расходы или налог меняются — наценка остаётся, цена подачи пересчитывается.
  const setCost = (cc: Costs) => { setC(cc); fromPct(pct, cc); };
  return (
    <div className="calc2">
      <div className="calc">
        <div><span>Закупка</span><b>{fmtMoney(cost)}</b></div>
        <label>Доп. расходы, сом<NumInput step="100" min={0} value={c.extra_fix} onChange={(n) => setCost({ ...c, extra_fix: n })} /></label>
        <label>Налог, %<NumInput step="0.5" min={0} value={c.tax_pct} onChange={(n) => setCost({ ...c, tax_pct: n })} /></label>
        <div><span>Себестоимость</span><b>{fmtMoney(cost + c.extra_fix)}</b><small className="muted">закупка + доп. расходы</small></div>
        <label>Наценка, %<input type="number" step="0.5" value={pct} onChange={(e) => fromPct(e.target.value)} /></label>
        <label>Цена подачи, сом<input type="number" value={bid} onChange={(e) => fromBid(e.target.value)} /></label>
        <div><span>Налог в подаче</span><b>{fmtMoney(x.tax)}</b><small className="muted">{c.tax_pct}% от цены подачи</small></div>
        <div><span>Чистая прибыль</span><b className={x.net > 0 && !over ? 'good' : 'bad'}>{fmtMoney(x.net)}</b>
          {limit != null && <small className={over ? 'bad' : 'muted'}>{over ? `выше лимита${label ? ` (${label})` : ''} на ${fmtMoney(b - limit)}` : `до лимита ${fmtMoney(limit - b)}`}</small>}</div>
      </div>
      <div className="calc-hint calc-save">{state === 'saving' ? 'Сохраняю…' : state === 'saved' ? 'Расчёт сохранён' : '\u00a0'}
        {state === 'saved' && <> · <button className="link small" onClick={async () => {
          await fetch('/api/calc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, k: skey, data: null }) });
          first.current = c.extra_fix !== base.extra_fix || c.tax_pct !== base.tax_pct || bid !== String(Math.round(bidAtMarkup(cost, markup, base)));
          setC(base); fromPct(String(Math.round(markup * 1000) / 10), base); setState('');
        }}>Сбросить</button></>}</div>
      {hint?.bid != null && hint.stats && (
        <div className="calc-hint">
          Победители похожих лотов снижали цену на ~{Math.round(hint.stats.median * 100)}% от лимита ({hint.stats.n} договоров).
          {' '}<button className="link small" onClick={() => fromBid(String(hint.bid))}>Подставить {fmtMoney(hint.bid)}</button>
          {hint.bid < cost + c.extra_fix && <span className="bad"> — это ниже вашей себестоимости</span>}
        </div>
      )}
    </div>
  );
}

function ItemRow({ it, onPick }: { it: ItemMatch; onPick: (key: string | null) => void }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ key: string; supplier: string; name: string; som: number }[] | null>(null);
  const c = it.chosen || it.cands.find(usable);
  const over = c && it.limit != null && c.som > it.limit;
  async function search() {
    if (!q.trim()) return;
    const r = await fetch(`/api/catalog?q=${encodeURIComponent(q)}`);
    setFound(r.ok ? await r.json() : []);
  }
  const value = it.status === 'absent' ? 'none' : it.status === 'pick' || it.status === 'exact' || it.status === 'spec' ? it.chosen!.key : '';
  return (
    <tr>
      <td className="txt">{it.text.slice(0, 260)}{it.text.length > 260 ? '…' : ''}
        {!!it.need?.length && <div className="small muted" style={{ marginTop: 4 }}>Из ТЗ прочитано: {it.need.length} характеристик{it.from_file ? ' (с учётом файла ТЗ)' : ''}</div>}
        {!!it.manual?.length && it.chosen && <div className="small" style={{ marginTop: 4 }} title="Сайт эти пункты ТЗ не сверяет — проверьте у поставщика">
          <span className="flag warm">Проверить вручную</span> {it.manual.join(', ')}</div>}
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
          {it.equiv && <span className="flag ok">Допускается эквивалент</span>}
          {it.strict_model && <span className="flag warm" title="В ТЗ указана конкретная модель без «или эквивалент» — замену могут не принять">Модель без эквивалента</span>}
          {c?.retail && <span className="flag warm" title="Цена с витрины магазина, а не дилерский прайс. Напишите магазину и спросите оптовую цену">
            Розничная цена — оптовую уточнить{c.url ? <> · <a href={c.url} target="_blank" rel="noreferrer">в магазине</a></> : null}</span>}
          {!it.chosen && <span className="flag warm">{it.status === 'possible' ? 'Подтвердить похожее или докупить на стороне' : 'Нет в прайсах — докупить на стороне'}</span>}
        </div>
        {!!it.kit?.length && (
          <div className="kit small">
            <div className="muted">{it.kit.some((k) => k.qty != null) ? 'Комплект из ТЗ' : 'Сборка по частям'} — на 1 {it.unit || 'шт'}: {fmtMoney(it.kit.reduce((a, k) => a + (k.c?.som || 0) * (k.qty ?? 1), 0))}
              {it.kit.some((k) => !k.c) ? ' без недостающих частей (в оценку прибыли не идёт, пока не найдены все)' : ''}</div>
            {it.kit.map((k, i) => (
              <div key={i} className="kit-row">
                <b>{k.part}{k.qty != null && k.qty !== 1 ? ` × ${k.qty}` : ''}</b>
                {k.c ? <span>{k.c.supplier} · {k.c.name.slice(0, 80)}{k.c.retail ? ' (розница, оптовую уточнить)' : ''}{k.est ? <span className="muted"> · похожее, проверить: {k.c.why}</span> : null}</span>
                  : <span className="hot-text">нет в прайсах — докупить ({k.text.slice(0, 60)})</span>}
                <span className="nowrap">{k.c ? fmtMoney(k.c.som) : '—'}</span>
              </div>
            ))}
          </div>
        )}
        {it.cands.some((x) => x.hint) && (
          <div className="kit small" title="Розничные цены магазинов Бишкека: в расчёт прибыли не идут. Подходит — выберите в списке справа и спросите у магазина оптовую цену">
            <div className="muted">Есть в магазинах (розница, проверить характеристики):</div>
            {it.cands.filter((x) => x.hint).map((x) => (
              <div key={x.key} className="kit-row">
                <b>{x.supplier.replace('Розница · ', '')}</b>
                <span>{x.url ? <a href={x.url} target="_blank" rel="noreferrer">{x.name.slice(0, 90)}</a> : x.name.slice(0, 90)}
                  <span className="muted"> · {x.why.replace('магазин, для сравнения: ', '')}</span></span>
                <span className="nowrap">{fmtMoney(x.som)}</span>
              </div>
            ))}
          </div>
        )}
        {it.tz_excerpt && <details className="small muted"><summary>Из файла ТЗ</summary><div style={{ whiteSpace: 'pre-wrap' }}>{it.tz_excerpt}</div></details>}</td>
      <td className="nowrap">{it.qty} {it.unit}</td>
      <td className="nowrap">{it.limit != null ? fmtMoney(it.limit) : '—'}</td>
      <td>
        <span className={`st ${it.status}`}>{STATUS[it.status]}</span>{it.chosen && <span className="muted small"> · {it.chosen.why}</span>}
        <select value={value} onChange={(e) => onPick(e.target.value || null)}>
          <option value="">{it.status === 'possible' ? '— выбрать из похожих —' : it.status === 'none' ? '— ничего не найдено —' : 'Автоматически'}</option>
          {it.chosen && !it.cands.some((x) => x.key === it.chosen!.key) && <option value={it.chosen.key}>{it.chosen.supplier} · {fmtMoney(it.chosen.som)} · {it.chosen.name.slice(0, 90)}</option>}
          {it.cands.filter((x) => !x.hint).map((x) => <option key={x.key} value={x.key}>{x.supplier} · {fmtMoney(x.som)} · {x.why} · {x.name.slice(0, 90)}</option>)}
          {it.cands.some((x) => x.hint) && (
            <optgroup label="Из магазинов (розница, для сравнения)">
              {it.cands.filter((x) => x.hint).map((x) => <option key={x.key} value={x.key}>{x.supplier.replace('Розница · ', '')} · {fmtMoney(x.som)} · {x.why.replace('магазин, для сравнения: ', '')} · {x.name.slice(0, 90)}</option>)}
            </optgroup>
          )}
          <option value="none">Нет у поставщиков</option>
        </select>
        <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
          <input placeholder="Найти в прайсах: модель, артикул…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} />
          <button className="btn sm" onClick={search}>Найти</button>
        </div>
        {found && (
          <div className="small" style={{ maxHeight: 180, overflow: 'auto', marginTop: 4 }}>
            {!found.length && <div className="muted">Ничего не нашлось.</div>}
            {found.map((x) => (
              <div key={x.key}><button className="link" onClick={() => { setFound(null); onPick(x.key); }}>Выбрать</button> {x.supplier} · {fmtMoney(x.som)} · {x.name.slice(0, 100)}</div>
            ))}
          </div>
        )}
      </td>
      <td className="nowrap">{c ? <span className={over ? 'hot-text' : ''}>{it.chosen ? '' : '≈'}{fmtMoney(c.som)}</span> : '—'}</td>
      <td className="nowrap">{c ? `${it.chosen ? '' : '≈'}${fmtMoney(c.som * it.qty)}` : '—'}</td>
    </tr>
  );
}
