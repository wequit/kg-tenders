// Полная модель подачи: от цены подачи вычитаем закупку, доставку, банк, прочие расходы и налоги.
// Используется и в калькуляторе лота, и в оценке прибыли в списках (тогда прибыль — чистая).
export type Costs = {
  delivery_pct: number;   // доставка, % от закупки
  delivery_fix: number;   // доставка, сом на лот
  bank_pct: number;       // комиссии банка и платежей, % от цены подачи
  other_fix: number;      // прочие расходы на тендер (документы, ЭЦП, курьер), сом
  vat: boolean;           // плательщик НДС 12%: к уплате НДС с наценки (закупка с НДС)
  sales_pct: number;      // налог с продаж / с выручки, % от цены подачи
  profit_pct: number;     // налог на прибыль, %
  gopp_pct: number;       // обеспечение заявки (ГОПП), % — деньги замораживаются, не расход
  contract_pct: number;   // обеспечение договора, % — тоже заморозка
};
export const DEFAULT_COSTS: Costs = { delivery_pct: 1, delivery_fix: 0, bank_pct: 0.5, other_fix: 0, vat: false, sales_pct: 1, profit_pct: 10, gopp_pct: 2, contract_pct: 0 };

const VAT = 12 / 112;

export type Breakdown = {
  bid: number; cost: number; delivery: number; bank: number; other: number; vat: number; sales: number; profit_tax: number;
  net: number; margin: number; breakeven: number; cushion: number; frozen: number; working: number;
};

export function breakdown(bid: number, cost: number, c: Costs): Breakdown {
  const delivery = cost * c.delivery_pct / 100 + c.delivery_fix;
  const bank = bid * c.bank_pct / 100;
  const other = c.other_fix;
  const vat = c.vat ? Math.max(0, bid - cost) * VAT : 0;
  const sales = bid * c.sales_pct / 100;
  const pre = bid - cost - delivery - bank - other - vat - sales;
  const profit_tax = Math.max(0, pre) * c.profit_pct / 100;
  const net = pre - profit_tax;
  const breakeven = breakevenBid(cost, c);
  const frozen = bid * (c.gopp_pct + c.contract_pct) / 100;
  return { bid, cost, delivery, bank, other, vat, sales, profit_tax, net, margin: bid > 0 ? net / bid : 0, breakeven,
    cushion: bid > 0 ? (bid - breakeven) / bid : 0, frozen, working: cost + delivery + other + frozen };
}

// Цена подачи, при которой чистая прибыль ровно ноль.
export function breakevenBid(cost: number, c: Costs) {
  const v = c.vat ? VAT : 0;
  const k = 1 - c.bank_pct / 100 - c.sales_pct / 100 - v;
  return k > 0 ? (cost * (1 - v) + cost * c.delivery_pct / 100 + c.delivery_fix + c.other_fix) / k : Infinity;
}

// Чистая прибыль при наценке m на закупку (для оценок в списках).
export const netAtMarkup = (cost: number, m: number, c: Costs) => breakdown(cost * (1 + m), cost, c).net;
