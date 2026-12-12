'use client';

import { useMemo, useState } from 'react';
import { applyMapping, type Generic, type Mapping, type PriceRow, type Currency } from '@/lib/priceParse';
import { fmtMoney } from '@/lib/fmt';

// Незнакомый прайс: сайт сам угадал колонки, пользователь проверяет их по предпросмотру и при нужде меняет.
export default function MapPrice({ file, g, busy, onSave, onCancel }: {
  file: string; g: Generic; busy: boolean;
  onSave: (p: { supplier: string; rows: PriceRow[]; date: string }) => void; onCancel: () => void;
}) {
  const [m, setM] = useState<Mapping>(g.map);
  const [supplier, setSupplier] = useState(g.supplier);
  const table = g.tables.find((t) => t.sheet === m.sheet) || g.tables[0];
  const rows = useMemo(() => applyMapping(table, m, supplier.trim() || 'Поставщик'), [table, m, supplier]);
  const width = Math.max(0, ...table.rows.slice(0, 200).map((r) => (r || []).length));
  const hdr = m.header >= 0 ? table.rows[m.header] || [] : [];
  const colName = (j: number) => { const h = String(hdr[j] ?? '').trim(); return `${String.fromCharCode(65 + (j % 26))}${h ? ` · ${h.slice(0, 30)}` : ''}`; };
  const cols = Array.from({ length: width }, (_, j) => j);
  const set = (k: keyof Mapping, v: string) => setM({ ...m, [k]: k === 'sheet' || k === 'currency' ? v : Number(v) });
  const Sel = ({ k, label, opt }: { k: 'name' | 'code' | 'price' | 'stock'; label: string; opt?: boolean }) => (
    <label>{label}
      <select value={m[k]} onChange={(e) => set(k, e.target.value)}>
        {opt && <option value={-1}>— нет —</option>}
        {cols.map((j) => <option key={j} value={j}>{colName(j)}</option>)}
      </select>
    </label>
  );
  return (
    <div className="panel map-price">
      <div className="panel-head">
        <h2>Новый формат прайса: {file}</h2>
        <span className={`pill ${g.sure ? 't-ok' : 't-warn'}`}>{g.sure ? 'колонки найдены' : 'проверьте колонки'}</span>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        Этот файл не похож на известные прайсы, поэтому колонки угадал по заголовкам. Проверьте предпросмотр внизу: в нём должны быть товары и правильные цены.
      </p>
      <div className="form-grid">
        <label>Поставщик<input value={supplier} onChange={(e) => setSupplier(e.target.value)} /></label>
        {g.tables.length > 1 && (
          <label>Лист<select value={m.sheet} onChange={(e) => set('sheet', e.target.value)}>{g.tables.map((t) => <option key={t.sheet}>{t.sheet}</option>)}</select></label>
        )}
        <label>Строка заголовков
          <input type="number" min={0} value={m.header + 1} onChange={(e) => set('header', String(Number(e.target.value) - 1))} />
        </label>
        <Sel k="name" label="Наименование" />
        <Sel k="price" label="Цена" />
        <label>Валюта цены
          <select value={m.currency} onChange={(e) => setM({ ...m, currency: e.target.value as Currency })}>
            <option value="KGS">сом</option><option value="USD">доллары</option><option value="KZT">тенге</option>
          </select>
        </label>
        <Sel k="code" label="Код / артикул" opt />
        <Sel k="stock" label="Наличие" opt />
      </div>
      <table className="rows">
        <thead><tr><th>Раздел</th><th>Наименование</th><th>Код</th><th className="num">Цена</th><th>Наличие</th></tr></thead>
        <tbody>
          {rows.slice(0, 8).map((r, i) => (
            <tr key={i}><td className="small muted">{r.category || '—'}</td><td>{r.name}</td><td className="small">{r.code || '—'}</td>
              <td className="num nowrap">{fmtMoney(r.price)} {r.currency === 'KGS' ? 'сом' : r.currency === 'USD' ? '$' : '₸'}</td><td className="small">{r.stock || '—'}</td></tr>
          ))}
          {!rows.length && <tr><td colSpan={5} className="muted">Ни одной позиции: поменяйте колонки или строку заголовков.</td></tr>}
        </tbody>
      </table>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn primary" disabled={busy || !rows.length || !supplier.trim()} onClick={() => onSave({ supplier: supplier.trim(), rows, date: g.date })}>
          Загрузить {rows.length.toLocaleString('ru-RU')} позиций
        </button>
        <button className="btn" disabled={busy} onClick={onCancel}>Отмена</button>
        {m.currency === 'USD' && <span className="muted small">Курс доллара для этого поставщика задаётся в настройках ниже.</span>}
      </div>
    </div>
  );
}
