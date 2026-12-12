'use client';

import type { Costs } from '@/lib/costs';

// Поля расходов и налогов: в настройках (по умолчанию для всех тендеров) и в калькуляторе лота.
export default function CostsForm({ c, onChange, compact }: { c: Costs; onChange: (c: Costs) => void; compact?: boolean }) {
  const num = (k: keyof Costs, label: string, step = '0.1', hint?: string) => (
    <label title={hint}>{label}
      <input type="number" step={step} min={0} value={c[k] as number} onChange={(e) => onChange({ ...c, [k]: Number(e.target.value) || 0 })} />
    </label>
  );
  return (
    <div className={`form-grid${compact ? ' compact' : ''}`}>
      {num('delivery_pct', 'Доставка, % от закупки')}
      {num('delivery_fix', 'Доставка, сом на лот', '100')}
      {num('bank_pct', 'Банк и платежи, % от подачи', '0.1', 'Комиссии за переводы поставщикам и получение оплаты')}
      {num('other_fix', 'Прочие расходы, сом', '100', 'Документы, ЭЦП, курьер, упаковка')}
      {num('sales_pct', 'Налог с выручки, %', '0.1', 'Налог с продаж или единый налог — по вашему режиму')}
      {num('profit_pct', 'Налог на прибыль, %', '1')}
      {num('gopp_pct', 'Обеспечение заявки (ГОПП), %', '0.5', 'Не расход: деньги замораживаются и возвращаются')}
      {num('contract_pct', 'Обеспечение договора, %', '0.5', 'Не расход: деньги замораживаются до исполнения')}
      <label className="check" style={{ alignSelf: 'end', fontSize: 13 }}>
        <input type="checkbox" checked={c.vat} onChange={(e) => onChange({ ...c, vat: e.target.checked })} /> Плательщик НДС 12%
      </label>
    </div>
  );
}
