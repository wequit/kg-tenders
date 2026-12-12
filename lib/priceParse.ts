// Разбор прайсов поставщиков в единый каталог: три знакомых формата (VS Trade, Альянс, Al-Style) и любой другой Excel/CSV.
// Работает в браузере: файл читается на компьютере, на сайт уходит уже готовый список позиций.
// Поставщик определяется по шапке файла, а не по имени.
import * as XLSX from 'xlsx';

export type PriceRow = {
  supplier: string; city: string; lead_days: number; category: string; name: string; code: string;
  brand: string; price: number; currency: 'USD' | 'KGS' | 'KZT'; stock: string; warranty: string;
};
export type Parsed = { supplier: string; rows: PriceRow[]; rate?: number; date?: string };

type Cell = string | number | null;
const str = (v: Cell) => (v == null ? '' : String(v).trim());
const isNum = (v: Cell): v is number => typeof v === 'number' && isFinite(v);

// Бренд: первое латинское слово с заглавной (HP, Canon, Hikvision…), без кодов моделей.
const NOT_BRAND = new Set(['USB', 'LED', 'LCD', 'IPS', 'VA', 'TN', 'SSD', 'HDD', 'RAM', 'DDR4', 'DDR5', 'Wi-Fi', 'WiFi', 'AVR', 'UPS', 'HDMI', 'IP', 'PoE', 'RJ45', 'UTP', 'FTP', 'SFP', 'AGM', 'Full', 'HD', 'Smart', 'Black', 'White', 'Cyan', 'Magenta', 'Yellow', 'Gray', 'BOX', 'Cart', 'Mouse', 'Tray', 'FHD', 'Curved', 'TV', 'Ci', 'PPA', 'Wi', 'Fi', 'A4', 'A3', 'PC', 'NVR', 'DVR', 'Pro']);
const KNOWN = ['HP', 'Epson', 'Canon', 'Xerox', 'Pantum', 'Brother', 'Kyocera', 'Ricoh', 'Konica', 'Samsung', 'LG', 'Asus', 'Acer', 'Lenovo', 'Dell', 'MSI',
  'Gigabyte', 'Huawei', 'Xiaomi', 'Hikvision', 'HiWatch', 'Ezviz', 'Dahua', 'TP-Link', 'Mercusys', 'Ruijie', 'MikroTik', 'Ubiquiti', 'D-Link', 'Cisco', 'Grandstream',
  'Ippon', 'FSP', 'SVC', 'APC', 'Eaton', 'Powercom', 'Ugreen', 'Unitek', 'Kingston', 'Samsung', 'WD', 'Seagate', 'Intel', 'AMD', 'Deepcool', 'A4Tech', 'Logitech',
  'Microlab', 'Konka', 'Midea', 'MDV', 'Euroklimat', 'Kitfort', 'Camelion', 'Philips', 'AOC', 'ViewSonic', 'BenQ', 'Optoma', 'Vivitek', 'Dreame', 'Defender', 'Genius'];
export function guessBrand(name: string) {
  const low = ` ${name.toLowerCase()} `;
  for (const b of KNOWN) if (new RegExp(`[^a-z]${b.toLowerCase().replace('-', '\\-')}[^a-z]`).test(low)) return b;
  for (const w of name.match(/[A-Za-z][A-Za-z\-&]+/g) || []) if (!NOT_BRAND.has(w) && /^[A-Z]/.test(w) && w.length > 1) return w;
  return '';
}

function vsTrade(wb: XLSX.WorkBook): Parsed {
  const rows: PriceRow[] = [];
  let date = '';
  for (const sn of wb.SheetNames) {
    const data = XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[sn], { header: 1, defval: null, raw: true });
    let hdr: string[] | null = null, sub = '';
    for (const r of data) {
      if (!r || r.every((c) => c == null)) continue;
      if (!date) date = (str(r[0]).match(/от (\d\d\.\d\d\.\d{4})/) || [])[1] || '';
      if (r[0] === 'ID товара') { hdr = r.map(str); continue; }
      if (!hdr) continue;
      if (isNum(r[0])) {
        const d = Object.fromEntries(hdr.map((h, i) => [h, r[i]]));
        const usd = isNum(d['D3']) ? d['D3'] : isNum(d['Спец.цена']) ? d['Спец.цена'] : null;
        if (usd == null) continue;
        const name = str(d['Описание']) || str(d['Артикул']);
        rows.push({ supplier: 'VS Trade', city: 'Алматы', lead_days: 14, category: `${sn} / ${sub}`, name, code: str(d['Код производителя']),
          brand: guessBrand(`${name} ${str(d['Артикул'])}`), price: usd, currency: 'USD',
          stock: str(d['Наличие']), warranty: str(d['Срок гарантии']) });
      } else if (typeof r[0] === 'string') sub = r[0].trim();
    }
  }
  return { supplier: 'VS Trade', rows, date };
}

function alliance(data: Cell[][]): Parsed {
  const rows: PriceRow[] = [];
  const path: Record<number, string> = {};
  let rate: number | undefined, date = '';
  for (const r0 of data) {
    const r = [...(r0 || []), null, null, null, null, null, null];
    const head = str(r[1]);
    const m = head.match(/курс\s*([\d.,]+)/i); if (m) rate = parseFloat(m[1].replace(',', '.'));
    const md = head.match(/на (\d\d\.\d\d\.\d{4})/); if (md) date = md[1];
    const code = r[1], name = r[2], price = r[3], comment = r[5];
    if (typeof name !== 'string' || !name.trim() || name.startsWith('Ценовая')) continue;
    const lvl = Math.floor((name.length - name.trimStart().length) / 4);
    if ((code == null || code === '') && (price == null || price === '')) {
      path[lvl] = name.trim().replace(/^\./, '');
      for (const k of Object.keys(path)) if (+k > lvl) delete path[+k];
      continue;
    }
    if (isNum(price)) {
      const cat = Object.keys(path).map(Number).filter((k) => k < lvl).sort((a, b) => a - b).map((k) => path[k]).join(' / ');
      rows.push({ supplier: 'Альянс', city: 'Бишкек', lead_days: 1, category: cat, name: name.trim(),
        code: isNum(code) ? String(Math.trunc(code)) : str(code), brand: guessBrand(name), price, currency: 'USD', stock: '', warranty: str(comment) });
    }
  }
  return { supplier: 'Альянс', rows, rate, date };
}

function alStyle(data: Cell[][], file: string): Parsed {
  const rows: PriceRow[] = [];
  let cat = '', sub = '', lastHdr = false;
  for (const r0 of data) {
    const r = [...(r0 || []), null, null, null, null, null, null];
    if (r[0] === 'Арт.' || r[1] === 'Сом' || r[2] === 'Сом') { lastHdr = false; continue; }
    if (r[1] && isNum(r[2])) {
      rows.push({ supplier: 'Al-Style', city: 'Бишкек', lead_days: 1, category: sub ? `${cat} / ${sub}` : cat, name: str(r[1]),
        code: str(r[0]), brand: guessBrand(str(r[1])), price: r[2], currency: 'KGS', stock: '', warranty: str(r[5]) });
      lastHdr = false;
    } else if (r[0] && !r[1] && typeof r[0] === 'string') {
      if (lastHdr) sub = r[0].trim(); else { cat = r[0].trim(); sub = ''; }
      lastHdr = true;
    }
  }
  return { supplier: 'Al-Style', rows, date: (file.match(/(\d\d\.\d\d\.\d{4})/) || [])[1] || '' };
}

export function parsePrice(buf: ArrayBuffer, file: string): Parsed {
  const wb = XLSX.read(buf, { type: 'array' });
  const first = XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: null, raw: true });
  const top = first.slice(0, 40).map((r) => (r || []).map(str).join('|')).join('\n');
  if (/ID товара/.test(top)) return vsTrade(wb);
  if (/Номенклатура\.Код/.test(top)) return alliance(first);
  if (/Арт\.\|Наименование товара/.test(top)) return alStyle(first, file);
  throw new Error('Не узнал формат прайса. Поддерживаются VS Trade (DEALER_PRICE), Альянс (price.xls) и Al-Style.');
}

// ================= Любой другой прайс =================
// Ищем строку заголовков по ключевым словам, угадываем колонки, а пользователь проверяет их в предпросмотре.
export type Currency = PriceRow['currency'];
export type Mapping = { sheet: string; header: number; name: number; code: number; price: number; stock: number; warranty: number; currency: Currency };
export type Table = { sheet: string; rows: Cell[][] };
export type Generic = { tables: Table[]; map: Mapping; sure: boolean; supplier: string; date: string };

const RX = {
  name: /наименован|название|номенклатур|товар|описание|продукц|позици|name|description|product|item/i,
  code: /^код|артикул|^арт|sku|part|p\/n|модел|model|code|vendor/i,
  price: /цена|стоим|price|прайс|дилер|опт|сом|usd|\$|тенге|kzt|руб/i,
  retail: /розн|retail|ррц|мрц/i,
  stock: /налич|остат|склад|кол-?во|количеств|stock|qty|available/i,
  warranty: /гарант|warranty/i,
};
export function currencyOf(text: string): Currency | null {
  if (/usd|\$|доллар|у\.?\s?е/i.test(text)) return 'USD';
  if (/kzt|тенге|₸|тг\b/i.test(text)) return 'KZT';
  if (/kgs|сом/i.test(text)) return 'KGS';
  return null;
}
const priceNum = (v: Cell): number | null => {
  if (isNum(v)) return v;
  const s = str(v).replace(/[\s ]/g, '').replace(/[^\d.,-]/g, '');
  if (!s || !/\d/.test(s)) return null;
  const n = parseFloat(s.replace(/,(?=\d{1,2}$)/, '.').replace(/,/g, ''));
  return isFinite(n) ? n : null;
};

function guessTable(t: Table): { map: Mapping; score: number } {
  let best = { score: -1, header: -1, cols: {} as Record<string, number> };
  t.rows.slice(0, 60).forEach((r, i) => {
    const cells = (r || []).map(str);
    const cols: Record<string, number> = {};
    let nameW = 0;
    cells.forEach((c, j) => {
      if (!c || c.length > 60) return;
      if (cols.code == null && /^(код|артикул|арт\b|sku|part|p\/n|модель|model)/i.test(c)) cols.code = j;
      else if (!/(^|[^a-zа-я])(id|код|code)([^a-zа-я]|$)|№/i.test(c) && RX.name.test(c) && !RX.price.test(c)) {
        // Наименование/описание важнее общего «товар».
        const w = /наименован|название|описание|description|name/i.test(c) ? 2 : 1;
        if (cols.name == null || w > nameW) { cols.name = j; nameW = w; }
      }
      else if (cols.code == null && RX.code.test(c)) cols.code = j;
      else if (RX.price.test(c) && !RX.stock.test(c)) {
        // Цена: дилерская/оптовая важнее розничной.
        if (cols.price == null || (RX.retail.test(cells[cols.price]) && !RX.retail.test(c))) cols.price = j;
      } else if (cols.stock == null && RX.stock.test(c)) cols.stock = j;
      else if (cols.warranty == null && RX.warranty.test(c)) cols.warranty = j;
    });
    const score = (cols.name != null ? 3 : 0) + (cols.price != null ? 3 : 0) + (cols.code != null ? 1 : 0) + (cols.stock != null ? 1 : 0);
    if (score > best.score) best = { score, header: i, cols };
  });
  const body = t.rows.slice(best.header + 1, best.header + 300);
  const width = Math.max(0, ...body.map((r) => (r || []).length));
  const stat = Array.from({ length: width }, (_, j) => {
    let num = 0, txt = 0, len = 0;
    for (const r of body) { const v = r?.[j]; if (priceNum(v) != null && !/[a-zа-я]{3}/i.test(str(v))) num++; else if (str(v)) { txt++; len += str(v).length; } }
    return { num, txt, avg: txt ? len / txt : 0 };
  });
  const cols = { ...best.cols };
  const texty = (j: number) => (stat[j] ? stat[j].txt * stat[j].avg : 0);
  // Колонка названий должна быть текстовой: если там в основном числа — берём самую «текстовую».
  if (cols.name != null && stat[cols.name] && stat[cols.name].num > stat[cols.name].txt) delete cols.name;
  // Без заголовков: название — самый «текстовый» столбец, цена — самый числовой справа от него.
  if (cols.name == null) cols.name = stat.reduce((b, _s, j) => (texty(j) > texty(b) ? j : b), 0);
  if (cols.price == null) {
    let bj = -1; stat.forEach((s, j) => { if (j !== cols.name && j !== cols.code && (bj < 0 || s.num > stat[bj].num)) bj = j; });
    cols.price = bj;
  }
  const top = t.rows.slice(0, Math.max(1, best.header + 1)).flat().map(str).join(' ');
  const hdrPrice = best.header >= 0 ? str(t.rows[best.header]?.[cols.price]) : '';
  const currency = currencyOf(hdrPrice) || currencyOf(top) || 'KGS';
  return {
    score: best.score + (stat[cols.price]?.num || 0) / 50,
    map: { sheet: t.sheet, header: best.score >= 3 ? best.header : -1, name: cols.name, code: cols.code ?? -1, price: cols.price, stock: cols.stock ?? -1, warranty: cols.warranty ?? -1, currency },
  };
}

export function analyzePrice(buf: ArrayBuffer, file: string): Generic {
  const wb = XLSX.read(buf, { type: 'array' });
  const tables = wb.SheetNames.map((sheet) => ({ sheet, rows: XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[sheet], { header: 1, defval: null, raw: true }) }))
    .filter((t) => t.rows.length > 1);
  if (!tables.length) throw new Error('В файле нет таблиц.');
  const g = tables.map((t) => guessTable(t)).sort((a, b) => b.score - a.score)[0];
  const supplier = file.replace(/\.[^.]+$/, '').replace(/\d\d\.\d\d\.\d{2,4}/g, '').replace(/\s(на|от)\s*$/i, '').replace(/[_-]+/g, ' ').replace(/(^|\s)(прайс|price|лист|list|dealer|бишкек|алматы)(?=\s|$)/gi, ' ').replace(/\(?\d+\)?/g, '').replace(/\s+(на|от)\s*$/i, '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Поставщик';
  const date = (file.match(/(\d\d\.\d\d\.\d{4})/) || [])[1] || '';
  return { tables, map: g.map, sure: g.score >= 6, supplier, date };
}

// Позиции по выбранным колонкам. Строка с названием без цены — заголовок раздела (категория).
export function applyMapping(t: Table, m: Mapping, supplier: string): PriceRow[] {
  const out: PriceRow[] = [];
  let cat = '';
  for (const r of t.rows.slice(m.header + 1)) {
    if (!r) continue;
    const name = str(r[m.name]);
    const price = priceNum(r[m.price]);
    if (!name) continue;
    if (price == null || price <= 0) { if (name.length < 80 && r.filter((c) => str(c)).length <= 2) cat = name; continue; }
    out.push({ supplier, city: '', lead_days: 3, category: cat, name, code: m.code >= 0 ? str(r[m.code]).replace(/\.0$/, '') : '',
      brand: guessBrand(name), price, currency: m.currency, stock: m.stock >= 0 ? str(r[m.stock]) : '', warranty: m.warranty >= 0 ? str(r[m.warranty]) : '' });
  }
  return out;
}

// Знакомый формат (VS Trade, Альянс, Al-Style) — готовый разбор, иначе null.
export function parseKnown(buf: ArrayBuffer, file: string): Parsed | null {
  try { return parsePrice(buf, file); } catch { return null; }
}
