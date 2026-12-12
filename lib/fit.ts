// Почему тендер подходит или нет — по сохранённой сверке (таблица matches).
import { fmtMoney } from './fmt';

export type LotSum = { lot: number; name: string; limit: number | null; cost: number | null; cost_est: number | null; total: number; exact: number;
  possible: number; profit: number; profit_est: number; bids: { markup: number; bid: number; over: boolean }[]; suppliers: string[];
  covered?: number; part_cost?: number; part_profit?: number; rest_est?: number | null; rest_budget?: number | null; rest_items?: string[] };
export type MatchRow = { profit: number | null; profit_est: number | null; profit_part?: number | null; items_total: number | null; items_exact: number | null;
  items_possible: number | null; summary: LotSum[] | null; flags: { gopp_urgent?: boolean; sample?: boolean; experience?: string | null; exp_ok?: string | null } | null };

export type FitKind = 'fit' | 'maybe' | 'partial' | 'over' | 'few' | 'none' | 'empty';
export const FIT: Record<FitKind, { name: string; hint: string }> = {
  fit: { name: 'Подходят', hint: 'Все позиции хотя бы одного лота нашлись точно или выбраны вручную, подача с наценкой из настроек укладывается в лимит' },
  maybe: { name: 'По похожим', hint: 'Лот закрывается похожими позициями из прайсов — откройте и подтвердите совпадения' },
  partial: { name: 'Подходит частично', hint: 'Часть позиций лота есть в прайсах (можно у разных поставщиков), остальное докупить на стороне — прибыль считается по закрытой части' },
  over: { name: 'Дороже лимита', hint: 'Товары есть в прайсах, но себестоимость с наценкой выше суммы лота' },
  few: { name: 'Мало совпадений', hint: 'Нашлась часть позиций, но прибыли на закрытой части нет или остальное не влезает в лимит' },
  none: { name: 'Нет в прайсах', hint: 'Ни одной позиции из ТЗ не нашлось в прайсах' },
  empty: { name: 'Без товаров', hint: 'На портале не указаны позиции лотов (часто услуги и работы)' },
};

export function classify(m: MatchRow): { kind: FitKind; reason: string } {
  const lots = m.summary || [];
  if ((m.profit || 0) > 0) {
    const ok = lots.filter((l) => l.profit > 0).length;
    return { kind: 'fit', reason: `Прибыль ${fmtMoney(m.profit)} сом, подходят лоты: ${ok} из ${lots.length}` };
  }
  if ((m.profit_est || 0) > 0) return { kind: 'maybe', reason: `≈${fmtMoney(m.profit_est)} сом, если подтвердить похожие позиции` };
  // Совсем мелкая прибыль на закрытой части (меньше 10 тыс.) — это «мало совпадений», а не «подходит частично».
  const part = lots.filter((l) => (l.part_profit || 0) >= 10000).sort((a, b) => (b.part_profit || 0) - (a.part_profit || 0))[0];
  if (part) {
    const pp = lots.reduce((a, l) => a + (l.part_profit || 0), 0);
    const rest = part.rest_est != null ? `докупить ≈${fmtMoney(part.rest_est)}` : part.rest_budget != null ? `на докупку в лимите ${fmtMoney(part.rest_budget)}` : 'докупить остальное';
    return { kind: 'partial', reason: `Закрыто ${part.covered} из ${part.total} позиций на ${fmtMoney(part.part_cost)} сом, прибыль ≈${fmtMoney(pp)} по закрытой части, ${rest}` };
  }
  const over = lots.find((l) => (l.cost ?? l.cost_est) != null && l.limit != null && (l.cost ?? l.cost_est)! * 1.12 > l.limit);
  if (over) return { kind: 'over', reason: `Себестоимость ${fmtMoney(over.cost ?? over.cost_est)} при лимите ${fmtMoney(over.limit)}` };
  if (!m.items_total) return { kind: 'empty', reason: 'В лотах нет списка товаров' };
  const found = (m.items_exact || 0) + (m.items_possible || 0);
  if (found) return { kind: 'few', reason: `Нашлось ${found} из ${m.items_total} позиций, ни один лот не закрыт целиком` };
  return { kind: 'none', reason: `Ни одной из ${m.items_total} позиций нет в прайсах` };
}
