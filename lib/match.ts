// Сверка позиций лотов с каталогом прайсов: точные совпадения по модели/артикулу,
// возможные совпадения по словам, себестоимость, подача с наценкой, прибыль, флаги риска.
import { extractParams, compare, type Params } from './specs';

// Чистая логика без базы: её используют пересчёт всех тендеров, страница тендера и JSON для Claude.

export type CatItem = {
  key: string; supplier: string; city: string | null; lead_days: number | null; category: string | null; name: string;
  code: string | null; brand: string | null; price: number; currency: string; stock: string | null; warranty: string | null;
};
export type Settings = {
  rates: Record<string, number>;   // курс USD→сом по поставщику ('*' — по умолчанию)
  kzt: number;                     // курс тенге→сом
  markups: [number, number];       // 0.12 и 0.15
  minProfit: number;               // порог прибыли для фильтра и Telegram
  goppDays: number;                // за сколько рабочих дней надо внести ГОПП деньгами
  notify: boolean;
};
export const DEFAULT_SETTINGS: Settings = { rates: { '*': 87.5, 'Альянс': 90 }, kzt: 0.17, markups: [0.12, 0.15], minProfit: 40000, goppDays: 2, notify: true };

export type TItem = { okgz?: string | null; unit?: string | null; qty?: number | null; price?: number | null; spec?: string | null };
export type TLot = { number?: string; name?: string; amount?: number | null; period?: string | null; condition?: string | null; items?: TItem[] };
export type TDetails = { lots?: TLot[]; quals?: { title: string; req: string }[]; gopp?: string | null; related?: string | null };

export const priceSom = (c: Pick<CatItem, 'supplier' | 'price' | 'currency'>, s: Settings) =>
  Math.round(c.currency === 'KGS' ? c.price : c.currency === 'KZT' ? c.price * s.kzt : c.price * (s.rates[c.supplier] ?? s.rates['*'] ?? 87.5));

// ---------- токены ----------
const STOP = new Set(('для или при под над без все это как его она они что так том тот эти этот также либо должен должна должно должны быть '
  + 'более менее не ни на по из от до за со во об шт штук штука тип вид цвет цвета наличие наличии комплект комплекте модель модели '
  + 'товар товара товары поставка поставки поставщик требования характеристики техническая спецификация описание наименование количество '
  + 'единица ед новый новая новое год года гарантия гарантии месяц месяцев не менее and the for with of to in on or black white').split(' '));

// «16 ГБ» → «16gb», «23,8"» → «23.8in» — чтобы цифры с единицами сравнивались между ТЗ и прайсом.
function normText(s: string) {
  return s.toLowerCase().replace(/ё/g, 'е')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/(\d+(?:\.\d+)?)\s*(гб|gb|гигабайт)(?![a-zа-я])/g, '$1gb').replace(/(\d+(?:\.\d+)?)\s*(тб|tb|терабайт)(?![a-zа-я])/g, '$1tb')
    .replace(/(\d+(?:\.\d+)?)\s*(мб|mb)(?![a-zа-я])/g, '$1mb').replace(/(\d+(?:\.\d+)?)\s*("|''|”|дюйм[а-я]*|inch)/g, '$1in')
    .replace(/(\d+)\s*(вт|w)(?![a-zа-я])/g, '$1w').replace(/(\d+)\s*(ва|va)(?![a-zа-я])/g, '$1va').replace(/(\d+)\s*(мач|mah)(?![a-zа-я])/g, '$1mah')
    .replace(/(\d+)\s*(стр|страниц)[а-я]*/g, '$1стр');
}
// Код модели: латиница + цифры, не характеристика вроде 16gb, 1920x1080, ddr4, usb3.
const GENERIC = /^(\d+(\.\d+)?(gb|tb|mb|in|w|va|mah|hz|ghz|mhz|mm|cm|m|k|p|ms|nt|wh|v|a|c|t|mp|bit|dpi|ppm|lm|kg|g|x|cd|mbps|gbps)|\d+x\d+.*|(ddr|lpddr|gddr|usb|cat|rj|hdmi|pcie|gen|lga|am|sata|wifi|ip|ieee|bt|dp|vga|ax|ac|win|windows|core|i|r|ryzen|cl|tdp|sfp|poe|lte|h)\d.*)$/;
const isModel = (x: string) => x.length >= 4 && /[a-z]/.test(x) && /\d/.test(x) && !/[а-я]/.test(x) && !GENERIC.test(x);
const stem = (w: string) => (/[а-я]/.test(w) ? w.slice(0, 6) : w);

// Слова (для похожести) и коды моделей (для точного совпадения).
export function tokenize(s: string) {
  const t = normText(s || '');
  const words = new Set<string>();
  const models = new Set<string>();
  for (const raw of t.match(/[a-zа-я0-9][a-zа-я0-9\-./+]*/g) || []) {
    const w = raw.replace(/[-./+]+$/, '');
    if (w.length < 2 || STOP.has(w)) continue;
    const m = w.replace(/[-./+]/g, '');
    if (isModel(m)) { models.add(m); for (const p of w.split(/[-/]/)) if (p !== w && isModel(p)) models.add(p); continue; }
    if (/[a-zа-я]/.test(w)) { if (w.length >= 3) words.add(stem(w)); for (const p of w.split(/[-/]/)) if (p.length >= 3 && p !== w && !STOP.has(p)) words.add(stem(p)); }
    else if (/\d/.test(w) && w.length >= 2) words.add(w);
  }
  return { words, models };
}
// Первое русское слово названия товара — его «тип» (Монитор, Картридж, Ноутбук…).
const HEAD_SKIP = new Set(['компле', 'набор', 'запасн', 'расход', 'издели', 'оборуд', 'устрой', 'прочие', 'прочее', 'электр', 'технич', 'товар', 'поставк', 'приобр', 'закупк', 'оргтех']);
const headStem = (name: string) => {
  for (const m of normText(name).match(/[а-я]{3,}/g) || []) { const st = stem(m); if (!STOP.has(m) && !HEAD_SKIP.has(st)) return st; }
  return null;
};

// ---------- индекс каталога ----------
type Entry = CatItem & { som: number; words: Set<string>; models: Set<string>; head: string | null; wsum: number; params: Params };
export type Index = { items: Entry[]; byKey: Map<string, Entry>; byModel: Map<string, Entry[]>; byHead: Map<string, Entry[]>; idf: (w: string) => number; s: Settings };

export function buildIndex(cat: CatItem[], s: Settings): Index {
  const df = new Map<string, number>();
  const items: Entry[] = cat.map((c) => {
    const { words, models } = tokenize(`${c.name} ${c.code || ''}`);
    if (c.code) { const m = c.code.toLowerCase().replace(/[-./+\s]/g, ''); if (isModel(m)) models.add(m); }
    for (const w of words) df.set(w, (df.get(w) || 0) + 1);
    return { ...c, som: priceSom(c, s), words, models, head: headStem(c.name), wsum: 0, params: extractParams(c.name) };
  });
  const N = items.length || 1;
  const idf = (w: string) => Math.log(1 + N / (df.get(w) || 1));
  const byModel = new Map<string, Entry[]>(), byHead = new Map<string, Entry[]>(), byKey = new Map<string, Entry>();
  for (const e of items) {
    e.wsum = [...e.words].reduce((a, w) => a + idf(w), 0) || 1;
    byKey.set(e.key, e);
    for (const m of e.models) (byModel.get(m) ?? byModel.set(m, []).get(m)!).push(e);
    if (e.head) (byHead.get(e.head) ?? byHead.set(e.head, []).get(e.head)!).push(e);
  }
  // Код, который встречается у многих позиций (ddr4, usb3, cat6…), — это характеристика, а не модель.
  for (const [m, list] of byModel) if (new Set(list.map((x) => x.name)).size > 25) byModel.delete(m);
  return { items, byKey, byModel, byHead, idf, s };
}

// ---------- сверка позиции ----------
export type Cand = { key: string; supplier: string; name: string; code: string | null; som: number; lead_days: number | null; score: number; why: string };
export type ItemMatch = {
  text: string; qty: number; unit: string | null; limit: number | null;
  status: 'pick' | 'exact' | 'spec' | 'possible' | 'none' | 'absent';   // spec — все характеристики ТЗ выполнены, absent — «нет у поставщиков»
  need: string[];   // характеристики, которые удалось прочитать из ТЗ
  chosen: Cand | null; cands: Cand[];
};
const toCand = (e: Entry, score: number, why: string): Cand =>
  ({ key: e.key, supplier: e.supplier, name: e.name, code: e.code, som: e.som, lead_days: e.lead_days, score: Math.round(score * 100) / 100, why });

// Название по ОКГЗ без кода: «30213100-6 : Портативные компьютеры» → «Портативные компьютеры».
const okgzName = (s: string | null | undefined) => (s || '').replace(/^[\d.\s\-–]+:\s*/, '').replace(/^[\d.\s]+$/, '');
// Разделы ОКГЗ, где вообще бывают товары из наших прайсов: техника, электрика, связь, безопасность, приборы, бытовая техника, ПО.
const OUR_OKGZ = new Set(['30', '31', '32', '35', '38', '39', '42', '48']);
export const okgzOurs = (s: string | null | undefined) => { const m = (s || '').match(/^\s*(\d{2})\d{6}/); return !m || OUR_OKGZ.has(m[1]); };

export function itemText(it: TItem) {
  const okgz = okgzName(it.okgz);
  return `${okgz}. ${it.spec || ''}`.trim();
}

export function matchItem(idx: Index, it: TItem, lotLimit: number | null, single: boolean, pick?: string, lotName?: string): ItemMatch {
  const text = itemText(it);
  if (!okgzOurs(it.okgz) && !pick) {
    const qty0 = it.qty && it.qty > 0 ? it.qty : 1;
    return { text: text.slice(0, 400), qty: qty0, unit: it.unit || null, limit: it.price || null, cands: [], need: [], status: 'none', chosen: null };
  }
  // Тип товара: первое значимое слово из ТЗ, из названия по ОКГЗ и из названия лота.
  const heads = new Set([headStem(it.spec || ''), headStem(okgzName(it.okgz)), single ? headStem(lotName || '') : null].filter(Boolean) as string[]);
  const qty = it.qty && it.qty > 0 ? it.qty : 1;
  const limit = it.price && it.price > 0 ? it.price : single && lotLimit ? lotLimit / qty : null;
  const { words, models } = tokenize(text);
  const need = extractParams(text);
  const needList = Object.keys(need).length;
  const okPrice = (som: number, hi: number) => !limit || (som >= limit * 0.1 && som <= limit * hi);

  // Точные: в тексте ТЗ есть код модели/артикул из прайса.
  const exact = new Map<string, { e: Entry; n: number; m: string }>();
  for (const m of models) for (const e of idx.byModel.get(m) || []) {
    if (!okPrice(e.som, 1.6)) continue;
    if (heads.size && e.head && !heads.has(e.head)) continue;   // модель принтера в ТЗ на картридж — не повод брать принтер
    const x = exact.get(e.key); if (x) { x.n++; x.m += `, ${m.toUpperCase()}`; } else exact.set(e.key, { e, n: 1, m: m.toUpperCase() });
  }
  // Доля описания товара из прайса, которая нашлась в ТЗ (+ бонус за совместимые модели, например «для MF3010»).
  const wscore = (e: Entry) => {
    let a = 0;
    for (const w of e.words) if (words.has(w)) a += idx.idf(w);
    for (const m of e.models) if (models.has(m)) a += 0.5 * e.wsum;
    return a / e.wsum;
  };
  const ex = [...exact.values()].map((x) => ({ ...x, w: wscore(x.e) })).sort((a, b) => b.n - a.n || b.w - a.w || a.e.som - b.e.som)
    .slice(0, 5).map((x) => toCand(x.e, 1 + x.w, `модель ${x.m}`));

  // Возможные: тот же тип товара (первое слово названия есть в ТЗ) и похожие характеристики.
  const pool = new Set<Entry>();
  for (const h of heads) for (const e of idx.byHead.get(h) || []) pool.add(e);
  // Если в ТЗ есть характеристики — берём только позиции, которые им не уступают, и сначала самые дешёвые из полностью подходящих.
  const scored = [...pool].filter((e) => !exact.has(e.key) && okPrice(e.som, 1.05))
    .map((e) => ({ e, w: wscore(e), c: compare(need, e.params) }))
    .filter((x) => !x.c.fail.length && (x.w >= 0.2 || (x.c.ok.length >= 1 && x.w >= 0.08)));
  const full = (x: (typeof scored)[number]) => needList >= 1 && x.c.ok.length === needList;
  const poss = scored
    .sort((a, b) => Number(full(b)) - Number(full(a)) || b.c.ok.length - a.c.ok.length || (full(a) ? a.e.som - b.e.som : b.w - a.w || a.e.som - b.e.som))
    .slice(0, 5)
    .map((x) => toCand(x.e, x.w + x.c.ok.length, full(x) ? `${needList >= 2 ? 'все характеристики' : 'подходит'}: ${x.c.ok.join(', ')}`
      : x.c.ok.length ? `совпало ${x.c.ok.length} из ${needList}: ${x.c.ok.join(', ')}` : `похоже на ${Math.round(x.w * 100)}%`));
  const specOk = needList >= 2 && poss.length > 0 && poss[0].why.startsWith('все характеристики');

  const cands = [...ex, ...poss];
  const base = { text: text.slice(0, 400), qty, unit: it.unit || null, limit, cands, need: Object.entries(need).map(([k, v]) => `${k}:${v}`) };
  if (pick === 'none') return { ...base, status: 'absent', chosen: null };
  if (pick) {
    const e = idx.byKey.get(pick);
    if (e) return { ...base, status: 'pick', chosen: cands.find((c) => c.key === pick) || toCand(e, 1, 'выбрано вручную') };
  }
  if (ex.length) return { ...base, status: 'exact', chosen: ex[0] };
  if (specOk) return { ...base, status: 'spec', chosen: poss[0] };
  if (poss.length) return { ...base, status: 'possible', chosen: null };
  return { ...base, status: 'none', chosen: null };
}

// ---------- лоты, прибыль, флаги ----------
export type LotResult = {
  lot: number; number: string | null; name: string; limit: number | null; period: string | null;
  items: ItemMatch[]; total: number; exact: number; possible: number;
  cost: number | null;        // себестоимость, если все позиции закрыты (точные/выбранные)
  cost_est: number | null;    // себестоимость с лучшими возможными совпадениями
  bids: { markup: number; bid: number; profit: number; over: boolean }[];
  profit: number; profit_est: number; suppliers: string[]; lead_days: number;
};
export type Flags = {
  gopp: 'money' | 'declaration' | 'none' | null; gopp_text: string | null; gopp_urgent: boolean; workdays: number | null;
  sample: boolean; experience: string | null; slow_supplier: boolean;
};
export type TenderResult = {
  lots: LotResult[]; flags: Flags; cost: number; profit: number; profit_est: number;
  items_total: number; items_exact: number; items_possible: number;
};

const round = (v: number) => Math.round(v);
function lotCalc(cost: number, limit: number | null, s: Settings) {
  return s.markups.map((m) => {
    const bid = round(cost * (1 + m));
    return { markup: m, bid, profit: round(cost * m), over: limit != null && bid > limit };
  });
}
// Прибыль лота при меньшей наценке (12%), если подача укладывается в лимит.
const lotProfit = (cost: number | null, limit: number | null, s: Settings) =>
  cost == null || cost <= 0 ? 0 : limit != null && cost * (1 + s.markups[0]) > limit ? 0 : round(cost * s.markups[0]);

// Рабочие дни (пн–пт) от сегодня до дня подачи, не считая его, по времени Бишкека.
export function workdaysUntil(deadline: string | Date | null, now = new Date()) {
  if (!deadline) return null;
  const bish = (d: Date) => new Date(d.getTime() + 6 * 3600e3);
  const d0 = bish(now), d1 = bish(new Date(deadline));
  const day = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  let n = 0;
  for (let t = day(d0); t < day(d1); t += 864e5) { const w = new Date(t).getUTCDay(); if (w !== 0 && w !== 6) n++; }
  return n;
}

export function goppKind(text: string | null | undefined): Flags['gopp'] {
  const t = (text || '').toLowerCase().trim();
  if (!t) return null;
  if (/деклар/.test(t)) return 'declaration';
  if (/^(нет|0|0%|не требуется|не предусмотр|отсутств|не устан)/.test(t)) return 'none';
  return 'money';
}

const SAMPLE_RE = /образ(ец|цы|ца|цов|цам)\b|предоставлени[ея] образ|демонстрац[а-я]+ (товара|образца)/i;
const EXP_RE = /опыт|аналогичн/i;
const periodDays = (p: string | null | undefined) => { const m = (p || '').match(/(\d+)\s*(к\.?\s*)?(календ|раб|дн|дней|день)/i); return m ? +m[1] : null; };

export function computeTender(idx: Index, d: TDetails, deadline: string | Date | null, picks: Record<string, string> = {}): TenderResult {
  const s = idx.s;
  const lots: LotResult[] = (d.lots || []).map((l, li) => {
    const items = (l.items || []).map((it, ii) => matchItem(idx, it, l.amount ?? null, (l.items || []).length === 1, picks[`${li}:${ii}`], l.name));
    const need = items.filter((x) => x.status !== 'absent');
    const full = items.length > 0 && items.every((x) => x.chosen);
    const cost = full ? round(items.reduce((a, x) => a + x.qty * x.chosen!.som, 0)) : null;
    const fullEst = items.length > 0 && items.every((x) => x.chosen || (x.status !== 'absent' && x.cands.length));
    const cost_est = fullEst ? round(items.reduce((a, x) => a + x.qty * (x.chosen || x.cands[0]).som, 0)) : null;
    const used = items.map((x) => x.chosen || x.cands[0]).filter(Boolean) as Cand[];
    return {
      lot: li, number: l.number || null, name: l.name || '', limit: l.amount ?? null, period: l.period || null, items,
      total: items.length, exact: items.filter((x) => x.status === 'exact' || x.status === 'spec' || x.status === 'pick').length,
      possible: need.filter((x) => x.status === 'possible').length,
      cost, cost_est, bids: lotCalc(cost ?? cost_est ?? 0, l.amount ?? null, s),
      profit: lotProfit(cost, l.amount ?? null, s), profit_est: lotProfit(cost_est, l.amount ?? null, s),
      suppliers: [...new Set(used.map((c) => c.supplier))], lead_days: Math.max(0, ...used.map((c) => c.lead_days || 0)),
    };
  });

  const all = [d.gopp, d.related, ...(d.quals || []).flatMap((q) => [q.title, q.req]), ...(d.lots || []).flatMap((l) => [l.name, l.condition, ...(l.items || []).map((i) => i.spec)])]
    .filter(Boolean).join('\n');
  const exp = (d.quals || []).find((q) => EXP_RE.test(`${q.title} ${q.req}`));
  const gopp = goppKind(d.gopp);
  const workdays = workdaysUntil(deadline);
  const flags: Flags = {
    gopp, gopp_text: d.gopp || null, workdays,
    gopp_urgent: gopp === 'money' && workdays != null && workdays < s.goppDays,
    sample: SAMPLE_RE.test(all),
    experience: exp ? `${exp.title}: ${exp.req}`.replace(/\s+/g, ' ').slice(0, 300) : null,
    slow_supplier: lots.some((l) => { const p = periodDays(l.period); return l.lead_days > 3 && p != null && p < l.lead_days + 6; }),
  };
  const items = lots.flatMap((l) => l.items);
  return {
    lots, flags,
    cost: lots.reduce((a, l) => a + (l.cost || 0), 0),
    profit: lots.reduce((a, l) => a + l.profit, 0),
    profit_est: lots.reduce((a, l) => a + Math.max(l.profit, l.profit_est), 0),
    items_total: items.length,
    items_exact: items.filter((x) => x.status === 'exact' || x.status === 'spec' || x.status === 'pick').length,
    items_possible: items.filter((x) => x.status === 'possible').length,
  };
}

// Краткая сводка для списка и уведомлений (без кандидатов).
export function summarize(r: TenderResult) {
  return r.lots.map((l) => ({
    lot: l.lot, number: l.number, name: l.name.slice(0, 120), limit: l.limit, cost: l.cost, cost_est: l.cost_est,
    total: l.total, exact: l.exact, possible: l.possible, profit: l.profit, profit_est: l.profit_est, bids: l.bids, suppliers: l.suppliers,
  }));
}
