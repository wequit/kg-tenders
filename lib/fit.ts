// Почему тендер подходит или нет — по сохранённой сверке (таблица matches).
import { fmtMoney } from './fmt';

export type LotSum = { lot: number; name: string; limit: number | null; cost: number | null; cost_est: number | null; total: number; exact: number;
  possible: number; profit: number; profit_est: number; bids: { markup: number; bid: number; over: boolean }[]; suppliers: string[]; retail?: boolean;
  covered?: number; part_cost?: number; part_profit?: number; rest_est?: number | null; rest_budget?: number | null; rest_items?: string[] };
export type MatchRow = { profit: number | null; profit_est: number | null; profit_part?: number | null; items_total: number | null; items_exact: number | null;
  items_possible: number | null; summary: LotSum[] | null; flags: { gopp?: 'money' | 'declaration' | 'none' | null; gopp_today?: boolean; gopp_urgent?: boolean; sample?: boolean; experience?: string | null; exp_ok?: string | null } | null };

export type FitKind = 'fit' | 'retail' | 'maybe' | 'partial' | 'look' | 'over' | 'few' | 'none' | 'empty';
export const FIT: Record<FitKind, { name: string; hint: string }> = {
  fit: { name: 'Подходят', hint: 'Все позиции хотя бы одного лота нашлись точно или выбраны вручную, подача с наценкой из настроек укладывается в лимит' },
  retail: { name: 'По рознице', hint: 'Лот сходится только с розничными ценами магазинов Бишкека (в дилерских прайсах этих товаров нет). Цена розничная — оптовую уточните у магазина, прибыль обычно будет выше' },
  maybe: { name: 'По похожим', hint: 'Лот закрывается похожими позициями из прайсов — откройте и подтвердите совпадения' },
  partial: { name: 'Подходит частично', hint: 'Часть позиций лота есть в прайсах (можно у разных поставщиков), остальное докупить на стороне — прибыль считается по закрытой части' },
  look: { name: 'Возможно подходит', hint: 'Тендер на технику из ваших разделов, но сверка не смогла уверенно найти товары: ТЗ только в PDF или картинкой, позиции без моделей, описание нестандартное, подробностей ещё нет или это работы с поставкой техники. Откройте и проверьте сами' },
  over: { name: 'Дороже лимита', hint: 'Товары есть в прайсах, но себестоимость с наценкой выше суммы лота' },
  few: { name: 'Мало совпадений', hint: 'Нашлась часть позиций, но прибыли на закрытой части нет или остальное не влезает в лимит' },
  none: { name: 'Нет в прайсах', hint: 'Ни одной позиции из ТЗ не нашлось в прайсах' },
  empty: { name: 'Без товаров', hint: 'На портале не указаны позиции лотов (часто услуги и работы)' },
};

// Какие магазины спросить об оптовой цене.
const shops = (lots: LotSum[]) => {
  const s = [...new Set(lots.flatMap((l) => l.suppliers).filter((x) => x.startsWith('Розница · ')).map((x) => x.slice(10)))];
  return s.length ? `Оптовую уточнить: ${s.join(', ')}` : 'Оптовую уточнить у магазина';
};

export function classify(m: MatchRow): { kind: FitKind; reason: string } {
  const lots = m.summary || [];
  if ((m.profit || 0) > 0) {
    const ok = lots.filter((l) => l.profit > 0);
    if (ok.every((l) => l.retail)) return { kind: 'retail', reason: `По розничным ценам прибыль ${fmtMoney(m.profit)} сом (лотов ${ok.length} из ${lots.length}). ${shops(ok)}` };
    return { kind: 'fit', reason: `Прибыль ${fmtMoney(m.profit)} сом, подходят лоты: ${ok.length} из ${lots.length}` };
  }
  if ((m.profit_est || 0) > 0) {
    const ok = lots.filter((l) => l.profit_est > 0);
    if (ok.every((l) => l.retail)) return { kind: 'retail', reason: `По розничным ценам ≈${fmtMoney(m.profit_est)} сом, если подтвердить похожие позиции. ${shops(ok)}` };
    return { kind: 'maybe', reason: `≈${fmtMoney(m.profit_est)} сом, если подтвердить похожие позиции` };
  }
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

// Техника из наших прайсов по названию тендера, лотов или позиций (регулярка для Postgres, без учёта регистра).
export const TECH_SQL = 'компьютер|ноутбук|моноблок|системн[а-я]* блок|монитор(?!инг)|принтер|мфу|копир|картридж|тонер|сканер|проектор|интерактивн|видеонаблюд|видеокамер|камер[аы] наблюд|регистратор|домофон|скуд|сигнализац|оргтехник|ибп|бесперебойн|стабилизатор|сервер|коммутатор|маршрутизатор|роутер|wi-?fi|точк[а-я]* доступа|сетев[а-я]* оборуд|витая пара|патч-?корд|телевизор|кондиционер|холодильник|стиральн|планшет|ssd|жестк[а-я]* диск|оперативн[а-я]* памят|комплектующ|клавиатур|ip-?телефон|плоттер|шредер|ламинатор';
// Медицина, ремонт зданий, промышленное оборудование — не наше, даже если в названии «сканер» или «стиральная».
export const NOT_TECH_SQL = 'томограф|рентген|ультразвук|медицинск|ремонт здани|промышленн';
// Разделы ОКГЗ уже, чем вся «техника»: компьютеры и оргтехника, картриджи, связь и видео, охрана, ИБП, кондиционеры и бытовая техника, ПО.
export const LOOK_OKGZ_SQL = '^(302|3012|3019211|3115|322|323|324|325|3512|3971|42512|48)';

// Тендер на технику, который сверка не закрыла: показываем во вкладке «Возможно подходит» с понятной причиной.
export type LookInfo = { goods: boolean; tech: boolean; has_tz: boolean; has_pdf: boolean };
export const LOOK_WHY = {
  works: 'Работы/услуги с техникой',
  nodata: 'Подробностей ещё нет',
  noitems: 'Позиций на портале нет',
  pdf: 'ТЗ только в PDF',
  few: 'Нашлась часть позиций',
  nomodel: 'Нет моделей, характеристики не совпали',
} as const;
export type LookWhy = keyof typeof LOOK_WHY;
export function lookReason(kind: FitKind | 'nodata', base: string, x: LookInfo, m: { items_total: number | null }): { why: LookWhy; reason: string } | null {
  if (!x.tech || !['none', 'few', 'empty', 'over', 'nodata'].includes(kind)) return null;
  if (!x.goods) return { why: 'works', reason: 'Вид закупки «Работы/Услуги»: сайт их не сверяет, но в названии техника (часто монтаж с поставкой)' };
  if (kind === 'over') return null;
  if (kind === 'nodata') return { why: 'nodata', reason: `${base} — сверки пока нет` };
  if (kind === 'empty') return { why: 'noitems', reason: x.has_pdf ? 'Позиций на портале нет, ТЗ в PDF — сайт PDF не читает' : 'Позиций лотов на портале нет — товары только в объявлении или файлах' };
  if (x.has_pdf && !x.has_tz) return { why: 'pdf', reason: `ТЗ только в PDF, сайт его не читает. ${base}` };
  if (kind === 'few') return { why: 'few', reason: `${base}. Проверьте остальные позиции вручную` };
  return { why: 'nomodel', reason: `${m.items_total} поз.: в описании нет моделей, а характеристики уверенно не совпали ни с одной позицией прайса` };
}
