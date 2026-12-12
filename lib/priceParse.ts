// Разбор прайсов поставщиков (VS Trade, Альянс, Al-Style) в единый каталог.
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
