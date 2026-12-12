// Простая модель подачи: чистая прибыль = цена подачи − закупка − доп. расходы − налог (% от цены подачи).
// Используется и в калькуляторе лота, и в оценке прибыли в списках.
export type Costs = {
  extra_fix: number;   // доп. расходы на лот, сом (доставка, документы, банк и т.п.)
  tax_pct: number;     // налог, % от цены подачи
};
export const DEFAULT_COSTS: Costs = { extra_fix: 0, tax_pct: 0 };

export const clean = (c?: Partial<Costs> | null): Costs => ({
  extra_fix: Number(c?.extra_fix) || 0, tax_pct: Number(c?.tax_pct) || 0,
});

export type Breakdown = { tax: number; net: number; breakeven: number };

export function breakdown(bid: number, cost: number, c: Costs): Breakdown {
  const tax = bid * c.tax_pct / 100;
  return { tax, net: bid - cost - c.extra_fix - tax, breakeven: breakevenBid(cost, c) };
}

// Цена подачи, при которой чистая прибыль ровно ноль.
export function breakevenBid(cost: number, c: Costs) {
  const k = 1 - c.tax_pct / 100;
  return k > 0 ? (cost + c.extra_fix) / k : Infinity;
}

// Чистая прибыль при наценке m на закупку (для оценок в списках).
export const netAtMarkup = (cost: number, m: number, c: Costs) => breakdown(cost * (1 + m), cost, clean(c)).net;
