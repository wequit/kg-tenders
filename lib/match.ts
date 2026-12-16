// Сверка позиций лотов с каталогом прайсов: точные совпадения по модели/артикулу,
// возможные совпадения по словам, себестоимость, подача с наценкой, прибыль, флаги риска.
import { extractParams, compare, manualChecks, type Params } from './specs';
import { isRetail } from './shared';

// Чистая логика без базы: её используют пересчёт всех тендеров, страница тендера и JSON для Claude.

export type CatItem = {
  key: string; supplier: string; city: string | null; lead_days: number | null; category: string | null; name: string;
  code: string | null; brand: string | null; price: number; currency: string; stock: string | null; warranty: string | null;
  url?: string | null;             // страница товара (розница)
};
import { DEFAULT_COSTS, bidAtMarkup, netAtMarkup, type Costs } from './costs';

export type Settings = {
  rates: Record<string, number>;   // курс USD→сом: один на все прайсы ('*')
  kzt: number;                     // курс тенге→сом
  markups: [number, number];       // 0.12 и 0.15
  minProfit: number;               // порог прибыли для фильтра и Telegram
  goppDays: number;                // за сколько рабочих дней надо внести ГОПП деньгами
  notify: boolean;
  companies: { name: string; sum: number }[];   // подтверждённый опыт поставок юрлиц за последние годы, сом
  costs: Costs;                    // доп. расходы и налоги: прибыль в оценках — чистая
  retail: boolean;                 // учитывать розничные цены магазинов (оптовую уточнять)
};
export const DEFAULT_SETTINGS: Settings = { rates: { '*': 90 }, kzt: 0.17, markups: [0.12, 0.15], minProfit: 40000, goppDays: 2, notify: true,
  companies: [], costs: DEFAULT_COSTS, retail: true };

export type TFile = { name: string; url: string };
// tz — текст из прикреплённого файла ТЗ (docx/xlsx), его скачивает сборщик.
export type TItem = { okgz?: string | null; unit?: string | null; qty?: number | null; price?: number | null; spec?: string | null; files?: TFile[]; tz?: string | null };
export type TLot = { number?: string; name?: string; amount?: number | null; period?: string | null; condition?: string | null; items?: TItem[]; files?: TFile[]; tz?: string | null };
export type TDetails = { lots?: TLot[]; quals?: { title: string; req: string }[]; gopp?: string | null; related?: string | null; files?: TFile[]; tz?: string | null };

export const priceSom = (c: Pick<CatItem, 'supplier' | 'price' | 'currency'>, s: Settings) =>
  Math.round(c.currency === 'KGS' ? c.price : c.currency === 'KZT' ? c.price * s.kzt : c.price * (s.rates['*'] || 90));

// ---------- токены ----------
const STOP = new Set(('для или при под над без все это как его она они что так том тот эти этот также либо должен должна должно должны быть '
  + 'более менее не ни на по из от до за со во об шт штук штука тип вид цвет цвета наличие наличии комплект комплекте модель модели '
  + 'товар товара товары поставка поставки поставщик требования характеристики техническая спецификация описание наименование количество '
  + 'единица ед новый новая новое год года гарантия гарантии месяц месяцев не менее and the for with of to in on or black white').split(' '));

// «16 ГБ» → «16gb», «23,8"» → «23.8in» — чтобы цифры с единицами сравнивались между ТЗ и прайсом.
function normText(s: string) {
  return s.toLowerCase().replace(/ё/g, 'е')
    .replace(/(?<![a-z\d])(\d+),(\d)/g, '$1.$2')
    .replace(/(\d+(?:\.\d+)?)\s*(гб|gb|гигабайт)(?![a-zа-я])/g, '$1gb').replace(/(\d+(?:\.\d+)?)\s*(тб|tb|терабайт)(?![a-zа-я])/g, '$1tb')
    .replace(/(\d+(?:\.\d+)?)\s*(мб|mb)(?![a-zа-я])/g, '$1mb').replace(/(\d+(?:\.\d+)?)\s*("|''|”|дюйм[а-я]*|inch)/g, '$1in')
    .replace(/(\d+)\s*(вт|w)(?![a-zа-я])/g, '$1w').replace(/(\d+)\s*(ва|va)(?![a-zа-я])/g, '$1va').replace(/(\d+)\s*(мач|mah)(?![a-zа-я])/g, '$1mah')
    .replace(/(\d+)\s*(стр|страниц)[а-я]*/g, '$1стр');
}
// Код модели: латиница + цифры, не характеристика вроде 16gb, 1920x1080, ddr4, usb3.
// Стандарты и протоколы — тоже не модели: 802.11be/ax/ac, 802.3at/af, IEEE…, ISO/ГОСТ, IPv6, WPA3, H.265, DVB-T2, 1000Base-T,
// скорости Wi-Fi AX3000/BE3600. Иначе «802.11be» в ТЗ находит в прайсе неттоп с Wi-Fi 7 по «коду» 80211be.
const GENERIC = /^(\d+(\.\d+)?(gb|tb|mb|in|w|va|mah|hz|ghz|mhz|mm|cm|m|k|p|ms|nt|wh|v|a|c|t|mp|bit|dpi|ppm|lm|kg|g|x|cd|mbps|gbps|rpm|mts|mt)|\d+x\d+.*|\d+x[a-z]+.*|(emt|cores|threads|ddr|lpddr|gddr|usb|cat|rj|hdmi|pcie|gen|lga|am|sata|wifi|ip|ieee|bt|dp|vga|ax|ac|be|win|windows|core|i|r|ryzen|cl|tdp|sfp|poe|lte|h|ipv|wpa|aes|sha|rsa|tls|ssl|hevc|mpeg|jpeg|ipx)\d.*|(802|8021|8023|80211)\d*[a-z]*|pc\d{1,2}\d{4,5}[a-z]*|(ieee|iso|gost|dvb|bluetooth|wifi)[a-z0-9]*|\d+g?base[a-z0-9]*)$/;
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
    // «10400/8G/256G/WiFi/win10», «10W/20W» — перечисление характеристик через «/», а не код модели.
    const sl = w.split('/');
    const listed = isModel(m) && (sl.length >= 3 || (sl.length === 2 && !sl.some((p) => isModel(p.replace(/[-.+]/g, '')))));
    if (isModel(m) && !listed) { models.add(m); for (const p of w.split(/[-/]/)) if (p !== w && isModel(p)) models.add(p); continue; }
    if (listed) {
      for (const p0 of sl) {
        const p = p0.replace(/[-.+]+$/, ''), q = p.replace(/[-.+]/g, '');
        if (isModel(q)) models.add(q);
        else if (/[a-zа-я]/.test(p)) { if (p.length >= 3 && !STOP.has(p)) words.add(stem(p)); }
        else if (/\d/.test(p) && p.length >= 2) words.add(p);
      }
      continue;
    }
    if (/[a-zа-я]/.test(w)) { if (w.length >= 3) words.add(stem(w)); for (const p of w.split(/[-/]/)) if (p.length >= 3 && p !== w && !STOP.has(p)) words.add(stem(p)); }
    else if (/\d/.test(w) && w.length >= 2) words.add(w);
  }
  return { words, models };
}
// Первое русское слово названия товара — его «тип» (Монитор, Картридж, Ноутбук…).
// Основа без окончания: «панели» и «панель», «доски» и «доска», «компьютеры» и «компьютер» — один тип.
// Сначала 6 букв, потом без окончания — чтобы «кабельный» и «кабель» дали одно и то же «кабел».
const hstem = (w: string) => w.slice(0, 6).replace(/(ие|ые|ий|ый|ой|ая|ое|ов|ей|а|я|ы|и|о|е|у|ю|ь|й)$/, '');
const HEAD_SKIP = new Set(('комплект набор запасные расходные изделия оборудование устройство прочие прочее электрические технические товары '
  + 'поставка приобретение закупка оргтехника').split(' ').map(hstem));
const ADJ = /(ый|ий|ой|ая|яя|ое|ее|ые|ие|ого|его|ую|юю|ых|их)$/;
// Тип товара по названию: первое значимое русское слово (p). Если это прилагательное («Интерактивная панель»,
// «Встраиваемый компьютер», «Школьная доска») — ещё и следующее слово (n) и само прилагательное (adj, как в словах).
export type Head = { p: string; n: string | null; adj: string | null };
export function headInfo(name: string): Head | null {
  const ws = (normText(name).match(/[а-я]{3,}/g) || []).filter((m) => !STOP.has(m));
  const i = ws.findIndex((m) => !HEAD_SKIP.has(hstem(m)));
  if (i < 0) return null;
  const w = ws[i], nx = ws[i + 1];
  const isAdj = ADJ.test(w) && !!nx && !ADJ.test(nx);
  return { p: hstem(w), n: isAdj ? hstem(nx) : null, adj: isAdj ? stem(w) : null };
}
export const headStem = (name: string) => headInfo(name)?.p ?? null;

// Комплектующие называют по-разному: «Оперативная память DDR5…», «Модуль памяти…», «DDR5 16GB Kingston…».
// Для них тип — общий ключ (#ram, #ssd…), по началу названия или по категории прайса.
const KINDS: [string, RegExp, RegExp | null][] = [
  ['#ram', /^(модул[а-я]* (оперативн[а-я]* )?памят|оперативн[а-я]* памят|памят[ьи] (озу|ram|ddr|dimm)|озу|ram|dimm|so-?dimm|ddr\d)/, /модул[а-я]* памят|\/\s*память|оперативн[а-я]* памят/],
  ['#ssd', /^((твердотельн[а-я]* )?(ssd|твердотельн)|накопител[а-я]* ssd|ssd)/, /ssd/],
  ['#hdd', /^(жестк[а-я]* диск|hdd|винчестер)/, /жестк[а-я]* диск|hdd/],
  ['#cpu', /^(процессор|cpu)/, /процессор/],
  ['#mb', /^(материнск|системн[а-я]* плат)/, /материнск/],
  ['#gpu', /^(видеокарт|графическ[а-я]* (карт|адаптер))/, /видеокарт/],
  ['#psu', /^блок[а-я]* питани/, /блок[а-я]* питани/],
];
export function kindOf(name: string, category?: string | null): string | null {
  const t = normText(name).replace(/^[^a-zа-я0-9]+/, '');
  for (const [k, re] of KINDS) if (re.test(t)) return k;
  const c = normText(category || '');
  if (c) for (const [k, , cre] of KINDS) if (cre && cre.test(c) && !/ноутбук|моноблок|компьютер|сервер|планшет/.test(t.slice(0, 30))) return k;
  return null;
}

// ---------- индекс каталога ----------
type Entry = CatItem & { som: number; words: Set<string>; models: Set<string>; head: string | null; noun: string | null; catHead: boolean; wsum: number; params: Params };
export type Index = { items: Entry[]; byKey: Map<string, Entry>; byModel: Map<string, Entry[]>; byHead: Map<string, Entry[]>; idf: (w: string) => number; s: Settings };

export function buildIndex(cat0: CatItem[], s: Settings): Index {
  const df = new Map<string, number>();
  const cat = s.retail === false ? cat0.filter((c) => !isRetail(c.supplier)) : cat0;
  const items: Entry[] = cat.map((c) => {
    const { words, models } = tokenize(`${c.name} ${c.code || ''}`);
    if (c.code) { const m = c.code.toLowerCase().replace(/[-./+\s]/g, ''); if (isModel(m)) models.add(m); }
    for (const w of words) df.set(w, (df.get(w) || 0) + 1);
    // Название без русских слов («Interactive Flat Panel HIKVISION…») — тип берём из последнего раздела прайса («Интерактивные доски»).
    const kind = kindOf(c.name, c.category);
    const hn = headInfo(c.name);
    const h = hn || headInfo((c.category || '').split('/').map((x) => x.trim()).filter(Boolean).pop() || '');
    return { ...c, som: priceSom(c, s), words, models, head: kind || h?.p || null, noun: kind ? null : h?.n || null, catHead: !kind && !hn && !!h,
      wsum: 0, params: extractParams(c.name) };
  });
  const N = items.length || 1;
  const idf = (w: string) => Math.log(1 + N / (df.get(w) || 1));
  const byModel = new Map<string, Entry[]>(), byHead = new Map<string, Entry[]>(), byKey = new Map<string, Entry>();
  for (const e of items) {
    e.wsum = [...e.words].reduce((a, w) => a + idf(w), 0) || 1;
    byKey.set(e.key, e);
    for (const m of e.models) (byModel.get(m) ?? byModel.set(m, []).get(m)!).push(e);
    for (const h of new Set([e.head, e.noun])) if (h) (byHead.get(h) ?? byHead.set(h, []).get(h)!).push(e);
  }
  // Код, который встречается у многих позиций (ddr4, usb3, cat6…), — это характеристика, а не модель.
  // Розница не в счёт (у магазинов десятки совместимых картриджей с одним кодом), но и у неё совсем общий код — не модель.
  for (const [m, list] of byModel) if (new Set(list.filter((x) => !isRetail(x.supplier)).map((x) => x.name)).size > 25 || new Set(list.map((x) => x.name)).size > 80) byModel.delete(m);
  return { items, byKey, byModel, byHead, idf, s };
}

// ---------- сверка позиции ----------
export type Cand = { key: string; supplier: string; name: string; code: string | null; som: number; lead_days: number | null; score: number; why: string;
  retail?: boolean; url?: string | null;   // retail — розничная цена магазина, оптовую уточнить
  hint?: boolean;      // розница для сравнения: в оценку прибыли не идёт, только подсказка в списке
  partial?: boolean;   // сборка/комплект, где не все части нашлись: цена неполная, в оценку не идёт
};
// Кандидат, по которому можно оценивать себестоимость (не подсказка и не неполный комплект).
export const usable = (c: Cand) => !c.hint && !c.partial;
export type ItemMatch = {
  text: string; qty: number; unit: string | null; limit: number | null;
  equiv: boolean;          // в ТЗ допускается эквивалент/аналог
  from_file: boolean;      // характеристики взяты из прикреплённого файла ТЗ
  strict_model: boolean;   // в ТЗ названа модель без «или эквивалент», а подобрана другая
  tz_excerpt: string | null;
  status: 'pick' | 'exact' | 'spec' | 'possible' | 'none' | 'absent';   // spec — все характеристики ТЗ выполнены, absent — «нет у поставщиков»
  need: string[];   // характеристики, которые удалось прочитать из ТЗ
  manual?: string[]; // требования ТЗ, которые сверка не проверяет (чехол, IPS, LTE…)
  kit?: KitPart[];  // позиция — сборка из комплектующих (ПК по частям): что нашлось по каждой части
  chosen: Cand | null; cands: Cand[];
};
export type KitPart = { part: string; text: string; c: Cand | null;
  qty?: number;      // штук части на 1 единицу позиции (комплект из ТЗ: панель + OPS + доска)
  est?: boolean;     // часть подобрана по похожим — проверить
};
// Сборка ПК в одной позиции: «ПРОЦЕССОР … ПАМЯТЬ … НАКОПИТЕЛЬ … МОНИТОР …». Части ищем по отдельности.
const KIT_PARTS: [string, RegExp][] = [
  ['Процессор', /процессор/], ['Материнская плата', /материнск[а-я]* плат/], ['Память', /оперативн[а-я]* памят|(?<![а-я])памят[ьи]|(?<![а-я])озу(?![а-я])/],
  ['Накопитель', /накопител|жестк[а-я]* диск/], ['Видеокарта', /видеокарт/], ['Блок питания', /блок[а-я]* питани/], ['Корпус', /(?<![а-я])корпус(?![а-я])/],
  ['Кулер', /(?<![а-я])кулер/], ['Монитор', /(?<![а-я])монитор(?![а-я])/], ['Клавиатура/мышь', /клавиатур|(?<![а-я])мыш[ьи]/], ['ИБП', /(?<![а-я])ибп(?![а-я])/],
];
function kitSegments(text: string) {
  const low = text.toLowerCase().replace(/ё/g, 'е');
  const at: { i: number; part: string }[] = [];
  for (const [part, re] of KIT_PARTS) {
    const g = new RegExp(re.source, 'g');
    for (const m of low.matchAll(g)) if (!at.some((x) => Math.abs(x.i - m.index!) < 3)) at.push({ i: m.index!, part });
  }
  at.sort((a, b) => a.i - b.i);
  // Одна часть — один кусок: повтор («клавиатура/мышь») не начинает новый.
  const segs: { part: string; text: string }[] = [];
  at.forEach((x, k) => {
    const end = k + 1 < at.length ? at[k + 1].i : text.length;
    const prev = segs[segs.length - 1];
    if (prev && prev.part === x.part) prev.text += text.slice(x.i, end); else segs.push({ part: x.part, text: text.slice(x.i, end) });
  });
  return segs;
}
function matchKit(idx: Index, text: string, limit: number | null): KitPart[] | null {
  const segs = kitSegments(text);
  if (new Set(segs.map((x) => x.part)).size < 3) return null;
  const parts = segs.map((sg) => {
    const { words, models } = tokenize(sg.text);
    const hit = new Map<string, { e: Entry; n: number; w: number }>();
    const share = (e: Entry) => [...e.words].filter((w) => words.has(w)).reduce((a, w) => a + idx.idf(w), 0) / (e.wsum || 1);
    for (const m of models) for (const e of idx.byModel.get(m) || []) {
      if (limit && e.som > limit) continue;
      const x = hit.get(e.key); if (x) x.n++; else hit.set(e.key, { e, n: 1, w: share(e) });
    }
    // Модель не распознана (i5-12400, H610M) — берём позицию прайса, чьё название почти целиком есть в описании части.
    if (!hit.size) for (const e of idx.items) {
      if (limit && e.som > limit) continue;
      const w = share(e);
      if (w >= 0.6) hit.set(e.key, { e, n: 0, w });
    }
    const best = [...hit.values()].sort((a, b) => b.n - a.n || rt(a.e) - rt(b.e) || b.w - a.w || a.e.som - b.e.som)[0];
    return { part: sg.part, text: sg.text.replace(/\s+/g, ' ').trim().slice(0, 160), c: best ? toCand(best.e, 1 + best.w, best.n ? 'модель' : `название ${Math.round(best.w * 100)}%`) : null };
  });
  // Сборка — когда хотя бы три части нашлись по модели, иначе это обычное описание с характеристиками.
  return parts.filter((x) => x.c).length >= 3 ? parts : null;
}
function kitCand(kit: KitPart[], set = false): Cand {
  const got = kit.filter((x) => x.c);
  const miss = kit.filter((x) => !x.c).map((x) => x.part.toLowerCase());
  const q = (x: KitPart) => x.qty ?? 1;
  return {
    key: 'kit:' + got.map((x) => x.c!.key).join('|'), supplier: [...new Set(got.map((x) => x.c!.supplier))].join(' + '),
    name: (set ? 'Комплект: ' : 'Сборка: ') + got.map((x) => `${x.part.toLowerCase()} ${x.c!.code || ''} ${q(x) !== 1 ? `${q(x)}×` : ''}${fmtSom(x.c!.som)}`.replace(/\s+/g, ' ')).join('; '),
    code: null, som: Math.round(got.reduce((a, x) => a + q(x) * x.c!.som, 0)), lead_days: Math.max(0, ...got.map((x) => x.c!.lead_days || 0)), score: 2,
    ...(got.some((x) => x.c!.retail) ? { retail: true } : {}),
    // Нашлись не все части — сумма неполная, себестоимость по ней не считаем (раньше лот выглядел дешевле, чем есть).
    ...(miss.length ? { partial: true } : {}),
    why: set ? `комплект: нашлось ${got.length} из ${kit.length}${got.some((x) => x.est) ? ' (часть по похожим)' : ''}${miss.length ? `, нет: ${miss.join(', ')}` : ''}`
      : `сборка: ${got.length} из ${kit.length} частей по моделям${miss.length ? `, нет: ${miss.join(', ')}` : ''}`,
  };
}

// Б/у и уценка в магазинах — для госзакупки (нужен новый товар) не предлагаем.
const USED_RE = /(^|[^а-яa-z])(б\/у|бу|уценк[а-я]*|восстановлен[а-я]*|refurbished)([^а-яa-z]|$)/i;

// Комплект из нескольких разных товаров в одной позиции: в таблице ТЗ строки «1 / описание / Штук / 8», «2 / …», «3 / …»
// (интерактивная панель + OPS-компьютер + школьная доска). Каждый товар ищем отдельно, цена позиции — сумма.
const ROW_UNIT = /^(шт|штук[аи]?|ед\.?|единиц[аы]?|компл[а-я]*\.?|комплект[а-я]*|набор[а-я]*|пар[аы]?|упак[а-я]*\.?)\.?$/i;
export function tzRows(text: string): { text: string; qty: number }[] {
  const lines = (text || '').split('\n').map((x) => x.trim());
  const rows: { text: string; qty: number }[] = [];
  for (let i = 0, want = 1; i < lines.length; i++) {
    if (lines[i] !== String(want)) continue;
    const desc: string[] = [];
    for (let j = i + 1; j < lines.length && j < i + 14; j++) {
      if (desc.length && ROW_UNIT.test(lines[j]) && /^\d+([.,]\d+)?$/.test(lines[j + 1] || '')) {
        rows.push({ text: desc.join(' ').replace(/\s+/g, ' ').trim(), qty: parseFloat(lines[j + 1].replace(',', '.')) });
        i = j + 1; want++;
        break;
      }
      if (lines[j]) desc.push(lines[j]);
    }
  }
  return rows.length >= 2 && rows.every((r) => r.text.length >= 5) ? rows : [];
}
function matchSet(idx: Index, it: TItem, rows: { text: string; qty: number }[]): KitPart[] {
  const itQty = it.qty && it.qty > 0 ? it.qty : 1;
  return rows.map((r, i) => {
    // Строка без понятного типа («85 дюймов, двойная система…») — тип берём из названия позиции по ОКГЗ.
    // Только для первой строки (это и есть основной товар позиции) или строки совсем без русского названия:
    // «школьная доска» не должна стать интерактивной панелью из-за ОКГЗ «Интерактивная доска».
    let m = matchItem(idx, { okgz: null, spec: r.text, qty: 1, price: null }, null, false);
    if (!m.cands.length && it.okgz && (i === 0 || !headInfo(r.text))) m = matchItem(idx, { okgz: it.okgz, spec: r.text, qty: 1, price: null }, null, false);
    const c = m.chosen || m.cands.find(usable) || null;
    const label0 = r.text.replace(/^[(\s]+/, '').split(/[,;:(]/)[0].trim().slice(0, 40);
    const label = /^\d/.test(label0) && i === 0 && okgzName(it.okgz) ? okgzName(it.okgz) : label0;
    return { part: label, text: r.text.slice(0, 160), c, qty: Math.round((r.qty / itQty) * 100) / 100, ...(c && !m.chosen ? { est: true } : {}) };
  });
}
const fmtSom = (v: number) => `${Math.round(v).toLocaleString('ru-RU')} с`;
const toCand = (e: Entry, score: number, why: string): Cand =>
  ({ key: e.key, supplier: e.supplier, name: e.name, code: e.code, som: e.som, lead_days: e.lead_days, score: Math.round(score * 100) / 100, why,
    ...(isRetail(e.supplier) ? { retail: true, url: e.url || null } : {}) });
// Дилерский прайс важнее розницы: при равном совпадении берём дилера (розница — запасной вариант, оптовую ещё уточнять).
const rt = (e: { supplier: string }) => Number(isRetail(e.supplier));

// Название по ОКГЗ без кода: «30213100-6 : Портативные компьютеры» → «Портативные компьютеры».
const okgzName = (s: string | null | undefined) => (s || '').replace(/^[\d.\s\-–]+:\s*/, '').replace(/^[\d.\s]+$/, '');
// Разделы ОКГЗ, где вообще бывают товары из наших прайсов: техника, электрика, связь, безопасность, приборы, бытовая техника, ПО.
const OUR_OKGZ = new Set(['30', '31', '32', '35', '38', '39', '42', '48']);
export const okgzOurs = (s: string | null | undefined) => { const m = (s || '').match(/^\s*(\d{2})\d{6}/); return !m || OUR_OKGZ.has(m[1]); };

export function itemText(it: TItem) {
  const okgz = okgzName(it.okgz);
  return `${okgz}. ${it.spec || ''}`.trim();
}

// Описание «см. файл», «прикреплено», «согласно приложению» или слишком короткое — тогда смотрим текст файла ТЗ.
const REF_RE = /прикреп|приложен|файл|см\.|согласно|во вложени|тех\.?\s*задани/i;
export const EQUIV_RE = /эквивалент|аналог|или\s+лучше|не\s+хуже|или\s+выше/i;
// Типы позиции: из описания (если это не ссылка на файл) и из названия по ОКГЗ.
const itemHeads = (it: TItem) => {
  const spec = (it.spec || '').trim();
  return [REF_RE.test(spec) ? null : headStem(spec), headStem(okgzName(it.okgz))].filter(Boolean) as string[];
};
// Кусок текста ТЗ про эту позицию: строки от первого упоминания её типа (Ноутбук, Монитор…)
// до строки, где начинается другая позиция лота (others — типы остальных позиций).
export function tzWindow(text: string, it: TItem, lotName?: string, others: string[] = [], whole = false): string {
  if (!text) return '';
  const lines = text.split('\n');
  const low = lines.map((x) => x.toLowerCase().replace(/ё/g, 'е'));
  const keys = [...itemHeads(it), headStem(lotName || '')].filter(Boolean) as string[];
  const stop = others.filter((o) => !keys.includes(o));
  for (const k of keys) {
    const i = low.findIndex((x) => x.includes(k));
    if (i < 0) continue;
    let out = lines[i], j = i + 1;
    while (j < lines.length && out.length < 1200 && !stop.some((o) => low[j].includes(o))) out += '\n' + lines[j++];
    return out.slice(0, 1500);
  }
  return whole && text.length <= 2000 ? text : '';
}
// Текст из файла ТЗ для позиции: сначала файл самой позиции, потом файл лота и тендера, если в описании ссылка на файл.
export function tzFor(it: TItem, lot: TLot | undefined, d: TDetails | undefined): string {
  const others = (lot?.items || []).filter((x) => x !== it).flatMap(itemHeads);
  if (it.tz) return tzWindow(it.tz, it, lot?.name, others, true);
  const spec = (it.spec || '').trim();
  if (spec.length >= 25 && !REF_RE.test(spec)) return '';
  return tzWindow(lot?.tz || '', it, lot?.name, others, (lot?.items || []).length === 1) || tzWindow(d?.tz || '', it, lot?.name, others);
}

// Слова назначения в названии позиции («холодильник для медицинских отходов», «фармацевтический», «лабораторный»):
// это другой товар, чем бытовой с тем же первым словом. Если такое слово есть в первых словах названия,
// а в названии из прайса его нет — позиция не «похожая». Пример: ЦСМ №8, холодильник для медотходов → бытовые Midea.
const PURPOSE: RegExp[] = [/медицин/, /фармац/, /лаборатор/, /вакцин/, /(?<![а-я])отход/, /взрывозащ/, /ветеринар/, /стоматолог/, /бактерицид/];
function purposeMiss(spec: string, name: string) {
  const head = normText(spec).split(/\s+/).slice(0, 6).join(' ');
  const low = normText(name);
  return PURPOSE.some((re) => re.test(head) && !re.test(low));
}

export function matchItem(idx: Index, it: TItem, lotLimit: number | null, single: boolean, pick?: string, lotName?: string, extra = ''): ItemMatch {
  const text0 = itemText(it);
  const text = extra ? `${text0}\n${extra}` : text0;
  const flags = { equiv: EQUIV_RE.test(text), from_file: !!extra, strict_model: false, tz_excerpt: extra ? extra.slice(0, 600) : null };
  if (!okgzOurs(it.okgz) && !pick) {
    const qty0 = it.qty && it.qty > 0 ? it.qty : 1;
    return { text: text0.slice(0, 400), qty: qty0, unit: it.unit || null, limit: it.price || null, ...flags, cands: [], need: [], status: 'none', chosen: null };
  }
  // Тип товара: первое значимое слово из ТЗ, из названия по ОКГЗ и из названия лота.
  const hi = [headInfo(it.spec || ''), headInfo(okgzName(it.okgz)), single ? headInfo(lotName || '') : null]
    .filter(Boolean) as Head[];
  const kinds = [kindOf(REF_RE.test(it.spec || '') ? '' : it.spec || ''), kindOf(okgzName(it.okgz))].filter(Boolean) as string[];
  const heads = new Set([...hi.map((h) => h.p), ...kinds]);                      // основной тип (первое слово)
  const nouns = new Set(hi.map((h) => h.n).filter(Boolean) as string[]);       // существительное после прилагательного
  const adjs = new Set(hi.map((h) => h.adj).filter(Boolean) as string[]);
  // Позиция прайса того же типа: то же первое слово; или её существительное — тип из ТЗ («Встраиваемый компьютер» для «OPS компьютер»);
  // или одно существительное при разных прилагательных — только если прилагательное из ТЗ есть в названии
  // («Школьная доска» ≠ «Интерактивная доска», «Доска маркерная» ≠ «Интерактивная доска»).
  // «Кабельный канал» — не «Кабель …»: совпало прилагательное из ТЗ с существительным прайса — это другой товар.
  const adjP = new Set(hi.filter((h) => h.adj).map((h) => h.p));
  const sameKind = (e: Entry) => (heads.has(e.head!) && !(adjP.has(e.head!) && !e.noun && !e.catHead)) || ((!!e.noun && (heads.has(e.noun) || nouns.has(e.noun)) || nouns.has(e.head!))
    && (!adjs.size || [...adjs].some((a) => e.words.has(a))));
  const qty = it.qty && it.qty > 0 ? it.qty : 1;
  const limit = it.price && it.price > 0 ? it.price : single && lotLimit ? lotLimit / qty : null;
  // Комплект из разных товаров по таблице ТЗ или сборка ПК по частям: считаем сумму частей, а не одну деталь как весь товар.
  // Только когда позиция в лоте одна: иначе строки таблицы ТЗ — это сами позиции лота, а не части одной.
  const rows = single ? tzRows(it.tz || extra) : [];
  const isSet = rows.length >= 2;
  const kit = isSet ? matchSet(idx, it, rows) : matchKit(idx, text0, limit);
  if (kit) {
    const kc = kitCand(kit, isSet);
    const complete = kit.every((x) => x.c);
    if (isSet && !pick) {
      const kbase = { text: text0.slice(0, 400), qty, unit: it.unit || null, limit, ...flags, need: [], kit, cands: kit.some((x) => x.c) ? [kc] : [] };
      if (complete && !kit.some((x) => x.est)) return { ...kbase, status: 'exact', chosen: kc };
      return { ...kbase, status: kit.some((x) => x.c) ? 'possible' : 'none', chosen: null };
    }
    const kbase = { text: text0.slice(0, 400), qty, unit: it.unit || null, limit, ...flags, need: [], kit, cands: [kc] };
    if (pick === 'none') return { ...kbase, status: 'absent', chosen: null };
    if (pick && pick !== kc.key) { const e = idx.byKey.get(pick); if (e) return { ...kbase, status: 'pick', chosen: toCand(e, 1, 'выбрано вручную') }; }
    if (pick === kc.key) return { ...kbase, status: 'pick', chosen: kc };
    return complete ? { ...kbase, status: 'exact', chosen: kc } : { ...kbase, status: 'possible', chosen: null };
  }
  const { words, models } = tokenize(text);
  const need = extractParams(text);
  const needList = Object.keys(need).length;
  const okPrice = (som: number, hi: number) => !limit || (som >= limit * 0.1 && som <= limit * hi);

  // Точные: в тексте ТЗ есть код модели/артикул из прайса.
  const exact = new Map<string, { e: Entry; n: number; m: string }>();
  for (const m of models) for (const e of idx.byModel.get(m) || []) {
    if (!okPrice(e.som, 1.6)) continue;
    if (heads.size && e.head && !e.catHead && !heads.has(e.head) && !nouns.has(e.head) && !(e.noun && (heads.has(e.noun) || nouns.has(e.noun)))) continue;   // модель принтера в ТЗ на картридж — не повод брать принтер
    const x = exact.get(e.key); if (x) { x.n++; x.m += `, ${m.toUpperCase()}`; } else exact.set(e.key, { e, n: 1, m: m.toUpperCase() });
  }
  // Доля описания товара из прайса, которая нашлась в ТЗ (+ бонус за совместимые модели, например «для MF3010»).
  const wscore = (e: Entry) => {
    let a = 0;
    for (const w of e.words) if (words.has(w)) a += idx.idf(w);
    for (const m of e.models) if (models.has(m)) a += 0.5 * e.wsum;
    return a / e.wsum;
  };
  const ex = [...exact.values()].map((x) => ({ ...x, w: wscore(x.e) })).sort((a, b) => b.n - a.n || rt(a.e) - rt(b.e) || b.w - a.w || a.e.som - b.e.som)
    .slice(0, 5).map((x) => toCand(x.e, 1 + x.w, `модель ${x.m}`));

  // Возможные: тот же тип товара (первое слово названия есть в ТЗ) и похожие характеристики.
  const pool = new Set<Entry>();
  for (const h of [...heads, ...nouns]) for (const e of idx.byHead.get(h) || []) if (sameKind(e)) pool.add(e);
  // Если в ТЗ есть характеристики — берём только позиции, которые им не уступают, и сначала самые дешёвые из полностью подходящих.
  // Поколение памяти (DDR4 ≠ DDR5) — должно совпадать, если указано и в ТЗ, и в прайсе.
  const ddr = [...words].filter((w) => /^(lp)?ddr\d$/.test(w));
  // Память: частота не ниже требуемой и тот же форм-фактор (SO-DIMM для ноутбуков ≠ DIMM).
  const memHz = (t: string) => { const m = normText(t).match(/(?<![\d.])(\d{4})\s*(mhz|мгц|mt\/?s|mts)/); return m ? +m[1] : null; };
  const sodimm = (t: string) => /so-?dimm|sodimm|для ноутбук/i.test(t);
  const hzNeed = heads.has('#ram') ? memHz(text) : null;
  const ddrOk = (e: Entry) => {
    const d = [...e.words].filter((w) => /^(lp)?ddr\d$/.test(w));
    if (ddr.length && d.length && !d.some((w) => ddr.includes(w))) return false;
    if (e.head !== '#ram') return true;
    if (sodimm(text) !== sodimm(e.name)) return false;
    const hz = memHz(e.name);
    return !hzNeed || !hz || hz >= hzNeed;
  };
  const purpose = `${it.spec || ''} ${single ? lotName || '' : ''}`;
  const similar = [...pool].filter((e) => !exact.has(e.key) && okPrice(e.som, 1.05) && ddrOk(e) && !purposeMiss(purpose, `${e.category || ''} ${e.name}`))
    .map((e) => ({ e, w: wscore(e), c: compare(need, e.params) }))
    .filter((x) => !x.c.fail.length && (x.w >= 0.2 || (x.c.ok.length >= 1 && x.w >= 0.08)));
  // Розница — тысячи позиций с длинными названиями: похожесть по словам там случайна. В оценку прибыли берём только когда совпали
  // все характеристики из ТЗ (хотя бы две) или название магазина почти целиком есть в ТЗ.
  const strictRetail = (x: (typeof similar)[number]) => !USED_RE.test(x.e.name) && ( (needList >= 2 && x.c.ok.length === needList) || x.w >= 0.6);
  const scored = similar.filter((x) => !isRetail(x.e.supplier) || strictRetail(x));
  // Остальные модели из магазинов того же типа — подсказкой в списке (adil: «чтобы предлагались модели из магазинов»):
  // сначала с большим числом совпавших характеристик, потом дешевле. В оценку не идут.
  const hints = similar.filter((x) => isRetail(x.e.supplier) && !strictRetail(x) && !USED_RE.test(x.e.name) && x.e.som >= 50 && (x.c.ok.length >= 1 || x.w >= 0.4))
    .sort((a, b) => b.c.ok.length - a.c.ok.length || a.e.som - b.e.som).slice(0, 3)
    .map((x) => ({ ...toCand(x.e, x.w + x.c.ok.length, `магазин, для сравнения: ${x.c.ok.length ? `совпало ${x.c.ok.length} из ${needList}: ${x.c.ok.join(', ')}` : `похоже на ${Math.round(x.w * 100)}%`}`), hint: true }));
  const full = (x: (typeof scored)[number]) => needList >= 1 && x.c.ok.length === needList;
  const poss = scored
    .sort((a, b) => Number(full(b)) - Number(full(a)) || b.c.ok.length - a.c.ok.length || rt(a.e) - rt(b.e) || (full(a) ? a.e.som - b.e.som : b.w - a.w || a.e.som - b.e.som))
    .slice(0, 5)
    .map((x) => toCand(x.e, x.w + x.c.ok.length, full(x) ? `${needList >= 2 ? 'все характеристики' : 'подходит'}: ${x.c.ok.join(', ')}`
      : x.c.ok.length ? `совпало ${x.c.ok.length} из ${needList}: ${x.c.ok.join(', ')}` : `похоже на ${Math.round(x.w * 100)}%`));
  const specOk = needList >= 2 && poss.length > 0 && poss[0].why.startsWith('все характеристики');

  const cands = [...ex, ...poss, ...hints];
  // Модель названа в ТЗ без «или эквивалент», а точной модели в прайсах нет — подбор по характеристикам рискованный.
  flags.strict_model = !ex.length && !flags.equiv && [...models].some((m) => /[a-z]{2,}/.test(m) && m.length >= 5);
  const base = { text: text0.slice(0, 400), qty, unit: it.unit || null, limit, ...flags, cands, need: Object.entries(need).map(([k, v]) => `${k}:${v}`), manual: manualChecks(text) };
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
  retail: boolean;              // в расчёте есть розничные цены магазинов (оптовую уточнить)
  // Частичное покрытие: часть позиций из прайсов, остальное докупается на стороне.
  covered: number;              // позиций закрыто (точно, по характеристикам или вручную)
  part_cost: number;            // себестоимость закрытых позиций
  part_limit: number | null;    // сколько заказчик заложил на закрытые позиции (если цены позиций известны)
  part_profit: number;          // прибыль на закрытых позициях при +12%, если остальное укладывается в лимит
  rest_est: number | null;      // оценка недостающих позиций по ценам заказчика
  rest_budget: number | null;   // сколько остаётся в лимите лота на недостающие позиции после нашей подачи
  rest_items: string[];         // недостающие позиции, кратко
};
export type Flags = {
  gopp: 'money' | 'declaration' | 'none' | null; gopp_text: string | null; gopp_urgent: boolean; workdays: number | null;
  sample: boolean; experience: string | null; slow_supplier: boolean;
  exp_need: number | null;      // сумма опыта, которую удалось прочитать из требования
  exp_ok: string | null;        // юрлицо, у которого опыта хватает
  gopp_today: boolean;          // ГОПП деньгами и сегодня последний день, чтобы успеть перевести
};
export type TenderResult = {
  lots: LotResult[]; flags: Flags; cost: number; profit: number; profit_est: number; profit_part: number;
  items_total: number; items_exact: number; items_possible: number;
};

const round = (v: number) => Math.round(v);
function lotCalc(cost: number, limit: number | null, s: Settings) {
  return s.markups.map((m) => {
    const bid = round(bidAtMarkup(cost, m, s.costs || DEFAULT_COSTS));
    return { markup: m, bid, profit: round(netAtMarkup(cost, m, s.costs || DEFAULT_COSTS)), over: limit != null && bid > limit };
  });
}
// Чистая прибыль лота (после расходов и налогов из настроек) при наценке из настроек, если подача укладывается в лимит.
const lotProfit = (cost: number | null, limit: number | null, s: Settings) =>
  cost == null || cost <= 0 ? 0 : limit != null && bidAtMarkup(cost, s.markups[0], s.costs || DEFAULT_COSTS) > limit ? 0 : Math.max(0, round(netAtMarkup(cost, s.markups[0], s.costs || DEFAULT_COSTS)));

// Лот закрыт не целиком: считаем прибыль на закрытых позициях, а недостающие оцениваем по ценам заказчика.
function partCalc(items: ItemMatch[], limit: number | null, s: Settings) {
  const got = items.filter((x) => x.chosen);
  const rest = items.filter((x) => !x.chosen);
  const part_cost = round(got.reduce((a, x) => a + x.qty * x.chosen!.som, 0));
  const sumLimit = (xs: ItemMatch[]) => (xs.length && xs.every((x) => x.limit != null) ? round(xs.reduce((a, x) => a + x.qty * x.limit!, 0)) : null);
  const part_limit = sumLimit(got);
  const rest_est = sumLimit(rest);
  const bid = bidAtMarkup(part_cost, s.markups[0], s.costs || DEFAULT_COSTS);
  const rest_budget = limit != null && got.length ? round(limit - bid) : null;
  // Закрытые позиции укладываются в свою долю лимита, а на остальное в лимите остаётся хотя бы оценка заказчика.
  const room = part_limit != null ? part_limit : limit != null ? limit - (rest_est ?? 0) : null;
  const okPart = got.length > 0 && rest.length > 0 && room != null && bid <= room && (rest_budget == null || rest_budget > 0);
  return {
    covered: got.length, part_cost, part_limit, rest_est, rest_budget,
    part_profit: okPart ? Math.max(0, round(netAtMarkup(part_cost, s.markups[0], s.costs || DEFAULT_COSTS))) : 0,
    rest_items: rest.map((x) => okgzName(x.text.split('. ')[0]) || x.text).map((x) => x.slice(0, 60)).slice(0, 6),
  };
}

// Сумма опыта из требования: «не менее 1,5 млн сом», «1 740 000 сом», «100% от суммы лота/контракта».
export function expNeed(text: string, total: number, lotMax = total): number | null {
  const t = text.toLowerCase().replace(/ё/g, 'е').replace(/\u00a0/g, ' ');
  const vals: number[] = [];
  for (const m of t.matchAll(/(\d+(?:[.,]\d+)?)\s*(млн|миллион)/g)) vals.push(parseFloat(m[1].replace(',', '.')) * 1e6);
  for (const m of t.matchAll(/(\d+(?:[.,]\d+)?)\s*(тыс)/g)) vals.push(parseFloat(m[1].replace(',', '.')) * 1e3);
  for (const m of t.matchAll(/(?<![\d.,])(\d{1,3}(?:[ .]\d{3})+|\d{5,})(?:[.,]\d{1,2})?(?!\s*(млн|миллион|тыс|%|год|г\.))/g)) {
    const v = Number(m[1].replace(/[ .]/g, ''));
    if (v >= 50000 && v < 1e10 && !(v >= 1990 && v <= 2100)) vals.push(v);
  }
  if (vals.length) return Math.round(Math.max(...vals));
  const p = t.match(/(\d{1,3})\s*%[^.]{0,40}(сумм|стоимост|цен|лот|контракт|договор)/);
  if (p && total > 0) return Math.round((+p[1] / 100) * total);
  // «на сумму не менее предусмотренной суммы лота» — сумма лота(ов).
  if (lotMax > 0 && /сумм[а-я]* (лота|контракта|договора)|стоимост[а-я]* лота/.test(t)) return Math.round(/лота/.test(t) ? lotMax : total);
  return null;
}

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

// ГОПП из текста приглашения / ТЗ / требований, когда на портале отдельного поля нет (zakupki.okmot.kg).
// ГОИД (обеспечение исполнения договора) — другое, его не берём. Пустой шаблон «в виде ____ (банковской гарантии, денежными…)» — пропускаем.
const GOPP_TXT = /(гопп|гарантийн[а-я]* обеспечени[а-я]* (предложени[а-я]*|конкурсн[а-я]* заявк[а-я]*|заявк[а-я]*))[^.;\n]{0,160}/gi;
export function goppFromText(text: string): { kind: Flags['gopp']; text: string } | null {
  let money: string | null = null;
  for (const m of text.matchAll(GOPP_TXT)) {
    const w = m[0];
    if (/_{3,}/.test(w)) continue;
    if (/не требуется|не предусмотр|не устанавлива|отсутству|без гопп/i.test(w)) return { kind: 'none', text: w.trim() };
    if (/деклар/i.test(w)) return { kind: 'declaration', text: w.trim() };
    if (!money && /денежн|банковск|гаранти[яи] банк|\d+([.,]\d+)?\s*%/i.test(w)) money = w.trim();
  }
  return money ? { kind: 'money', text: money } : null;
}

const SAMPLE_RE = /образ(ец|цы|ца|цов|цам)(?![а-я])|предоставлени[ея] образ|демонстрац[а-я]+ (товара|образца)/i;
// В файлах ТЗ «образец» бывает и в «образец заполнения», поэтому там ищем строже.
const SAMPLE_TZ_RE = /(предостав|представ)[а-я]* образ|образ(ец|цы|цов) (товара|продукции)/i;
const EXP_RE = /опыт|аналогичн/i;
const periodDays = (p: string | null | undefined) => { const m = (p || '').match(/(\d+)\s*(к\.?\s*)?(календ|раб|дн|дней|день)/i); return m ? +m[1] : null; };

export function computeTender(idx: Index, d: TDetails, deadline: string | Date | null, picks: Record<string, string> = {}): TenderResult {
  const s = idx.s;
  const lots: LotResult[] = (d.lots || []).map((l, li) => {
    const items = (l.items || []).map((it, ii) => matchItem(idx, it, l.amount ?? null, (l.items || []).length === 1, picks[`${li}:${ii}`], l.name, tzFor(it, l, d)));
    const need = items.filter((x) => x.status !== 'absent');
    const full = items.length > 0 && items.every((x) => x.chosen);
    const cost = full ? round(items.reduce((a, x) => a + x.qty * x.chosen!.som, 0)) : null;
    const best = (x: ItemMatch) => x.chosen || (x.status !== 'absent' ? x.cands.find(usable) : undefined);
    const fullEst = items.length > 0 && items.every((x) => best(x));
    const cost_est = fullEst ? round(items.reduce((a, x) => a + x.qty * best(x)!.som, 0)) : null;
    const used = items.map(best).filter(Boolean) as Cand[];
    const part = partCalc(items, l.amount ?? null, s);
    return {
      ...part,
      lot: li, number: l.number || null, name: l.name || '', limit: l.amount ?? null, period: l.period || null, items,
      total: items.length, exact: items.filter((x) => x.status === 'exact' || x.status === 'spec' || x.status === 'pick').length,
      possible: need.filter((x) => x.status === 'possible').length,
      cost, cost_est, bids: lotCalc(cost ?? cost_est ?? 0, l.amount ?? null, s),
      profit: lotProfit(cost, l.amount ?? null, s), profit_est: lotProfit(cost_est, l.amount ?? null, s),
      suppliers: [...new Set(used.map((c) => c.supplier))], lead_days: Math.max(0, ...used.map((c) => c.lead_days || 0)),
      retail: used.some((c) => c.retail),
    };
  });

  const all = [d.gopp, d.related, ...(d.quals || []).flatMap((q) => [q.title, q.req]), ...(d.lots || []).flatMap((l) => [l.name, l.condition, ...(l.items || []).map((i) => i.spec)])]
    .filter(Boolean).join('\n');
  const exp = (d.quals || []).find((q) => EXP_RE.test(`${q.title} ${q.req}`));
  const tzAll = [d.tz, ...(d.lots || []).flatMap((l) => [l.tz, ...(l.items || []).map((i) => i.tz)])].filter(Boolean).join('\n');
  const fromText = d.gopp ? null : goppFromText(`${all}\n${tzAll}`);
  const gopp = goppKind(d.gopp) ?? fromText?.kind ?? null;
  const workdays = workdaysUntil(deadline);
  const flags: Flags = {
    gopp, gopp_text: d.gopp || (fromText ? `из текста: ${fromText.text.slice(0, 160)}` : null), workdays,
    gopp_urgent: gopp === 'money' && workdays != null && workdays < s.goppDays,
    sample: SAMPLE_RE.test(all) || SAMPLE_TZ_RE.test(tzAll),
    experience: exp ? `${exp.title}: ${exp.req}`.replace(/\s+/g, ' ').slice(0, 300) : null,
    exp_need: null, exp_ok: null,
    // Последний день для перевода — только в будни (по Бишкеку), в выходные банк не переведёт.
    gopp_today: gopp === 'money' && workdays != null && workdays === s.goppDays && [1, 2, 3, 4, 5].includes(new Date(Date.now() + 6 * 3600e3).getUTCDay()),
    slow_supplier: lots.some((l) => { const p = periodDays(l.period); return l.lead_days > 3 && p != null && p < l.lead_days + 6; }),
  };
  if (exp) {
    flags.exp_need = expNeed(`${exp.title} ${exp.req}`, lots.reduce((a, l) => a + (l.limit || 0), 0), Math.max(0, ...lots.map((l) => l.limit || 0)));
    if (flags.exp_need != null) flags.exp_ok = (s.companies || []).filter((c) => c.sum >= flags.exp_need!).sort((a, b) => a.sum - b.sum)[0]?.name ?? null;
  }
  const items = lots.flatMap((l) => l.items);
  return {
    lots, flags,
    cost: lots.reduce((a, l) => a + (l.cost || 0), 0),
    profit: lots.reduce((a, l) => a + l.profit, 0),
    profit_est: lots.reduce((a, l) => a + Math.max(l.profit, l.profit_est), 0),
    profit_part: lots.reduce((a, l) => a + (l.profit > 0 ? 0 : l.part_profit), 0),
    items_total: items.length,
    items_exact: items.filter((x) => x.status === 'exact' || x.status === 'spec' || x.status === 'pick').length,
    items_possible: items.filter((x) => x.status === 'possible').length,
  };
}

// Краткая сводка для списка и уведомлений (без кандидатов).
export function summarize(r: TenderResult) {
  return r.lots.map((l) => ({
    lot: l.lot, number: l.number, name: l.name.slice(0, 120), limit: l.limit, cost: l.cost, cost_est: l.cost_est,
    total: l.total, exact: l.exact, possible: l.possible, profit: l.profit, profit_est: l.profit_est, bids: l.bids, suppliers: l.suppliers, retail: l.retail,
    covered: l.covered, part_cost: l.part_cost, part_profit: l.part_profit, rest_est: l.rest_est, rest_budget: l.rest_budget, rest_items: l.rest_items,
  }));
}
