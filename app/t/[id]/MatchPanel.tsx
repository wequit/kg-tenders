'use client';

import { useState } from 'react';
import { fmtMoney } from '@/lib/fmt';
import type { TenderResult, LotResult, ItemMatch } from '@/lib/match';

const STATUS: Record<ItemMatch['status'], string> = {
  exact: 'Точное совпадение', spec: 'Подходит по характеристикам', pick: 'Выбрано вручную', possible: 'Возможные совпадения', none: 'Нет в прайсах', absent: 'Отмечено: нет у поставщиков',
};

// Сверка лотов с прайсами: себестоимость, подача с наценкой, прибыль; выбор совпадения вручную.
export default function MatchPanel({ id, initial, catalog }: { id: string; initial: TenderResult; catalog: number }) {
  const [r, setR] = useState(initial);
  const [busy, setBusy] = useState(false);
  async function pick(lot: number, item: number, key: string | null) {
    setBusy(true);
    const res = await fetch('/api/pick', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, lot, item, key }) });
    if (res.ok) setR((await res.json()).result);
    setBusy(false);
  }
  if (!catalog) return <div className="note-box">Прайсы ещё не загружены. Загрузите их на странице <a href="/prices">«Прайсы»</a>, и здесь появится расчёт.</div>;
  const f = r.flags;
  return (
    <div style={{ opacity: busy ? 0.6 : 1 }}>
      <div className="match-line" style={{ marginBottom: 12 }}>
        {r.profit > 0 && <span className="profit">Прибыль {fmtMoney(r.profit)} сом</span>}
        {r.profit <= 0 && r.profit_est > 0 && <span className="profit est">Прибыль ≈{fmtMoney(r.profit_est)} сом по похожим</span>}
        <span className="mcount">Точно {r.items_exact} из {r.items_total}{r.items_possible ? `, похожих ${r.items_possible}` : ''}</span>
        {f.gopp === 'money' && <span className={`flag ${f.gopp_urgent ? 'hot' : 'warm'}`}>ГОПП деньгами{f.workdays != null ? ` · до подачи ${f.workdays} раб. дн.` : ''}</span>}
        {f.gopp === 'declaration' && <span className="flag ok">ГОПП декларацией</span>}
        {f.sample && <span className="flag warm">Упоминается образец</span>}
        {f.slow_supplier && <span className="flag warm">Срок поставки короче, чем везёт поставщик</span>}
      </div>
      {f.experience && <div className="note-box" style={{ marginBottom: 12 }}><b>Опыт:</b> {f.experience}</div>}
      {r.lots.map((l) => <Lot key={l.lot} l={l} pick={pick} />)}
    </div>
  );
}

function Lot({ l, pick }: { l: LotResult; pick: (lot: number, item: number, key: string | null) => void }) {
  const cost = l.cost ?? l.cost_est;
  const est = l.cost == null;
  return (
    <div className="mt-lot">
      <div className="mt-head">
        <span className="lot-no">{l.number || `Лот ${l.lot + 1}`}</span><b>{l.name}</b>
        <span className="sp">{l.limit != null ? `лимит ${fmtMoney(l.limit)} сом` : ''}</span>
      </div>
      {cost != null && cost > 0 ? (
        <div className="mt-calc">
          <div><span>Себестоимость{est ? ' (по похожим)' : ''}</span><b>{est ? '≈' : ''}{fmtMoney(cost)}</b></div>
          {l.bids.map((b) => (
            <div key={b.markup}><span>Подача +{Math.round(b.markup * 100)}%</span><b className={b.over ? 'bad' : ''}>{fmtMoney(b.bid)}</b>
              <small className={b.over ? 'hot-text' : 'muted'}>{b.over ? 'выше лимита' : `прибыль ${fmtMoney(b.profit)}`}</small></div>
          ))}
          {l.limit != null && <div><span>Запас до лимита</span><b className={l.limit - cost > 0 ? 'good' : 'bad'}>{fmtMoney(l.limit - cost)}</b></div>}
          <div><span>Поставщики</span><b style={{ fontSize: 13 }}>{l.suppliers.join(', ') || '—'}</b>{l.lead_days > 1 && <small className="muted">доставка до {l.lead_days} дн.</small>}</div>
        </div>
      ) : <p className="muted small">Не все позиции лота нашлись в прайсах — себестоимость не посчитать. Выберите совпадения вручную или отметьте «нет у поставщиков».</p>}
      {!!l.items.length && (
        <table className="mt-items">
          <thead><tr><th>Товар из ТЗ</th><th>Кол-во</th><th>Лимит/ед.</th><th style={{ width: '40%' }}>Из прайса</th><th>Цена/ед.</th><th>Сумма</th></tr></thead>
          <tbody>{l.items.map((it, i) => <ItemRow key={i} it={it} onPick={(k) => pick(l.lot, i, k)} />)}</tbody>
        </table>
      )}
    </div>
  );
}

function ItemRow({ it, onPick }: { it: ItemMatch; onPick: (key: string | null) => void }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ key: string; supplier: string; name: string; som: number }[] | null>(null);
  const c = it.chosen || it.cands[0];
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
        {!!it.need?.length && <div className="small muted" style={{ marginTop: 4 }}>Из ТЗ прочитано: {it.need.length} характеристик</div>}</td>
      <td className="nowrap">{it.qty} {it.unit}</td>
      <td className="nowrap">{it.limit != null ? fmtMoney(it.limit) : '—'}</td>
      <td>
        <span className={`st ${it.status}`}>{STATUS[it.status]}</span>{it.chosen && <span className="muted small"> · {it.chosen.why}</span>}
        <select value={value} onChange={(e) => onPick(e.target.value || null)}>
          <option value="">{it.status === 'possible' ? '— выбрать из похожих —' : it.status === 'none' ? '— ничего не найдено —' : 'Автоматически'}</option>
          {it.chosen && !it.cands.some((x) => x.key === it.chosen!.key) && <option value={it.chosen.key}>{it.chosen.supplier} · {fmtMoney(it.chosen.som)} · {it.chosen.name.slice(0, 90)}</option>}
          {it.cands.map((x) => <option key={x.key} value={x.key}>{x.supplier} · {fmtMoney(x.som)} · {x.why} · {x.name.slice(0, 90)}</option>)}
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
