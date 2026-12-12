'use client';

import type { Costs } from '@/lib/costs';

// Доп. расходы и налог: в настройках (для всех тендеров) и в калькуляторе лота.
export default function CostsForm({ c, onChange, compact }: { c: Costs; onChange: (c: Costs) => void; compact?: boolean }) {
  const num = (k: keyof Costs, label: string, step: string, hint?: string) => (
    <label title={hint}>{label}
      <input type="number" step={step} min={0} value={c[k]} onChange={(e) => onChange({ ...c, [k]: Number(e.target.value) || 0 })} />
    </label>
  );
  return (
    <div className={`form-grid${compact ? ' compact' : ''}`}>
      {num('extra_fix', 'Доп. расходы, сом', '100', 'Доставка, документы, банк — всё, что тратите на лот сверх закупки')}
      {num('tax_pct', 'Налог, % от цены подачи', '0.5', 'По вашему режиму налогообложения')}
    </div>
  );
}
