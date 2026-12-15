// Розничные цены магазинов Бишкека: наличие и цена с витрины, без входа.
// Это НЕ дилерские прайсы: цена розничная, оптовую adil уточняет у магазина сам, если тендер сходится.
//
// Магазины выбраны по проверке 15.12.2026: цены видны без входа, robots.txt не запрещает разделы каталога и Store API.
//   wizard.kg, imarket.kg — WooCommerce Store API (/wp-json/wc/store/v1/products, JSON по 100 товаров);
//   ultra.kg, intermedia.kg — Bitrix (шаблон dresscode), страницы разделов каталога ?PAGEN_1=N.
//   spectr.kg — картриджи и ЗИП: публичный прайс xlsx, ссылка на него на главной (лист с колонкой price_som).
// Не берём: enter.kg (robots: Crawl-delay 120 и запрет для ИИ-ботов), softech.kg/sulpak.kg/kivano.kg (403 для ботов),
// technodom.kg (цены рисуются скриптом), а поиск (/search) у всех закрыт robots.txt — его не трогаем.
//
// Запуск: node collector/retail.mjs [out.json]
//   с SITE_URL и INGEST_TOKEN — отправляет на сайт (POST /api/retail, по магазину);
//   с путём файла — ещё и пишет всё в JSON (для ветки retail-data и проверки сверки).
//   RETAIL_ONLY=ultra.kg,wizard.kg — только эти магазины.
import { writeFileSync } from 'node:fs';
import { unzip, xmlEnt } from './tzfiles.mjs';

const UA = 'Mozilla/5.0 (compatible; TaptymPriceBot/1.0; +https://taptymm.vercel.app)';
const DELAY = 1500;                 // пауза между запросами к одному магазину
const MAX_PAGES = 400;              // предохранитель на раздел
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, tries = 4) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/json;q=0.9,*/*;q=0.8' }, redirect: 'follow', signal: AbortSignal.timeout(60000) });
      if (r.status >= 500 && i < tries - 1) { await sleep(5000 * (i + 1)); continue; }
      return { status: r.status, url: r.url, text: await r.text(), headers: r.headers };
    } catch (e) {
      if (i >= tries - 1) return { status: 0, url, text: '', headers: new Headers(), error: String(e.cause?.code || e.message) };
      await sleep(5000 * (i + 1));
    }
  }
}

const ent = (s) => s.replace(/&nbsp;|&#160;/g, ' ').replace(/&quot;/g, '"').replace(/&#0?39;|&#8217;/g, "'").replace(/&amp;/g, '&')
  .replace(/&#8243;/g, '"').replace(/&#8242;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
const clean = (s) => ent(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const num = (s) => { const v = Number(String(s || '').replace(/&nbsp;/g, '').replace(/[^\d.,]/g, '').replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.')); return Number.isFinite(v) ? v : 0; };

// Разделы, где бывают товары для тендеров: техника, оргтехника, сеть, видеонаблюдение, бытовая техника, мебель для офиса.
const KEEP = /noutbuk|kompyut|monitor|printer|mfu|orgtekh|raskhod|kartridzh|komplekt|periferi|setev|server|video|proektor|istochnik|zashchit|ibp|interaktiv|planshet|bytov|televiz|audio|multimed|ofis|pos|torgov|skud|telefon|gadzhet|aksessuar|elektron|klimat|kondicion|mebel|kresl|instrument|smart|naushn|fotoapp/i;
const SKIP = /kosmet|krasot|parfum|zoo|odezhd|obuv|detsk|igrushk|sport|avto|produkt|kantstov|knig|rasprodazh|stock|uslug|servis/i;

// ---------- Bitrix (dresscode) ----------
function parseBitrix(html, base) {
  const out = [];
  const parts = html.split(/<div class="item product sku"/).slice(1);
  for (const p of parts) {
    const id = p.match(/data-product-id="(\d+)"/)?.[1];
    const name = clean(p.match(/class="name"[^>]*>\s*<span class="middle">([\s\S]*?)<\/span>/)?.[1]);
    const href = p.match(/<a href="([^"]+)" class="name"/)?.[1];
    const priceRaw = p.match(/<a class="price">([\s\S]*?)<span class="measure"|<a class="price">([\s\S]*?)<\/a>/);
    const price = num(clean(priceRaw?.[1] ?? priceRaw?.[2] ?? '').replace(/(сом|с|c)\.?$/i, ''));
    if (!id || !name || !price) continue;
    const maxQ = p.match(/data-max-quantity="(\d+)"/)?.[1];
    const avail = /class="[^"]*outOfStock/.test(p) ? 'нет в наличии' : /class="[^"]*onOrder/.test(p) ? 'под заказ'
      : /class="[^"]*inStock/.test(p) ? 'в наличии' : maxQ && +maxQ > 0 ? `в наличии ${maxQ}` : null;
    out.push({ id, name, price, stock: avail, url: href ? new URL(href, base).href : null });
  }
  return out;
}
async function crawlBitrix(host) {
  const base = `https://${host}`;
  const root = await get(`${base}/catalog/`);
  if (root.status !== 200) throw new Error(`каталог ${root.status} ${root.error || ''}`);
  const sections = [...new Set([...root.text.matchAll(/href="(\/catalog\/[a-z0-9_\-]+\/)"/g)].map((m) => m[1]))]
    .filter((s) => KEEP.test(s) && !SKIP.test(s));
  const items = new Map();
  const queue = sections.map((sec) => ({ sec, depth: 0 }));
  const seen = new Set(sections);
  while (queue.length) {
    const { sec, depth } = queue.shift();
    let pages = 1, before = items.size;
    const cat = clean(root.text.match(new RegExp(`href="${sec}"[^>]*>([\\s\\S]{0,200}?)</a>`))?.[1] || sec.split('/').filter(Boolean).pop()).slice(0, 60);
    for (let n = 1; n <= Math.min(pages, MAX_PAGES); n++) {
      await sleep(DELAY);
      const r = await get(`${base}${sec}${n > 1 ? `?PAGEN_1=${n}` : ''}`);
      if (r.status !== 200) { console.log(`  ${host}${sec} стр. ${n}: ${r.status} ${r.error || ''}`); break; }
      for (const m of r.text.matchAll(/[?&]PAGEN_1=(\d+)/g)) pages = Math.max(pages, +m[1]);
      const got = parseBitrix(r.text, base);
      // Раздел без товаров на первой странице (только плитки подразделов) — обходим его подразделы.
      if (n === 1 && got.length < 5 && depth < 2) {
        const esc = sec.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
        for (const m of r.text.matchAll(new RegExp(`href="(${esc}[a-z0-9_\\-]+/)"`, 'g')))
          if (!seen.has(m[1]) && !SKIP.test(m[1])) { seen.add(m[1]); queue.push({ sec: m[1], depth: depth + 1 }); }
      }
      let fresh = 0;
      for (const it of got) if (!items.has(it.id)) { items.set(it.id, { ...it, category: cat }); fresh++; }
      if (!got.length || (n > 1 && !fresh)) break;   // пустая страница или страницы пошли по кругу
    }
    console.log(`  ${host}${sec}: стр. ${pages}, +${items.size - before}`);
  }
  return [...items.values()];
}

// ---------- WooCommerce Store API ----------
async function crawlWoo(host) {
  const items = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const r = await get(`https://${host}/wp-json/wc/store/v1/products?per_page=100&page=${page}`);
    if (r.status === 400) break;   // страницы закончились
    if (r.status !== 200) throw new Error(`Store API стр. ${page}: ${r.status} ${r.error || ''}`);
    let list;
    try { list = JSON.parse(r.text); } catch { throw new Error(`Store API стр. ${page}: не JSON`); }
    if (!Array.isArray(list) || !list.length) break;
    for (const p of list) {
      const minor = p.prices?.currency_minor_unit || 0;
      const price = Number(p.prices?.price || 0) / 10 ** minor;
      if (!price || (p.prices?.currency_code && p.prices.currency_code !== 'KGS')) continue;
      items.push({
        id: String(p.id), name: clean(p.name), price, url: p.permalink || null, code: p.sku || null,
        stock: p.is_in_stock ? (clean(p.stock_availability?.text) || 'в наличии') : 'нет в наличии',
        category: clean(p.categories?.[0]?.name || '') || null,
        brand: clean(p.brands?.[0]?.name || p.attributes?.find((a) => /производ|бренд/i.test(a.name))?.terms?.[0]?.name || '') || null,
      });
    }
    const total = Number(r.headers.get('x-wp-totalpages') || 0);
    if (total && page >= total) break;
    await sleep(DELAY);
  }
  return items;
}

// ---------- прайс xlsx (spectr.kg) ----------
// Лист «Прайс Spectr»: A — наименование, B — краткое описание (для каких принтеров), D — price_som, E — артикул.
// Второй лист — цены услуг сервиса, его не берём. Строки без цены — заголовки разделов («ЛАЗЕРНЫЕ Ч/Б КАРТРИДЖИ HP, CANON»).
async function crawlSpectr(host) {
  const home = await get(`https://${host}/`);
  const url = home.text.match(/https?:\/\/[^"' ]+\/wp-content\/uploads\/[^"' ]+\.xlsx/i)?.[0];
  if (!url) throw new Error('ссылка на прайс xlsx не найдена');
  const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`прайс ${r.status}`);
  const z = unzip(Buffer.from(await r.arrayBuffer()), (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const shared = [...(z['xl/sharedStrings.xml'] || '').matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map((m) => xmlEnt([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')));
  let best = [];
  for (const [name, x] of Object.entries(z)) {
    if (!name.includes('worksheets')) continue;
    let col = null, cat = null;
    const items = [];
    for (const row of x.split('<row').slice(1)) {
      const c = {};
      for (const m of row.matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const v = (m[3] || '').match(/<v>([\s\S]*?)<\/v>/)?.[1];
        const t = /t="inlineStr"/.test(m[2]) ? xmlEnt((m[3] || '').match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] || '') : /t="s"/.test(m[2]) && v != null ? shared[+v] : v != null ? xmlEnt(v) : '';
        if (t !== '') c[m[1]] = String(t).trim();
      }
      if (!col) {   // строка заголовков: ищем колонку цены в сомах
        const k = Object.keys(c).find((k) => /price_som|цена.*сом/i.test(c[k]));
        if (k) col = { price: k, name: Object.keys(c).find((k) => /наименование/i.test(c[k])) || 'A', desc: Object.keys(c).find((k) => /описание/i.test(c[k])), code: Object.keys(c).find((k) => /артикул/i.test(c[k])) };
        continue;
      }
      const nm = c[col.name], price = num(c[col.price]);
      if (nm && !price) { cat = nm.slice(0, 80); continue; }
      if (!nm || !price) continue;
      const desc = col.desc ? c[col.desc] : '';
      items.push({ id: c[col.code] || `${items.length}`, name: `${nm}${desc ? ` (для ${desc})` : ''}`.slice(0, 450), price, code: null,   // артикул магазина (SP123) — не модель, в сверку не идёт
        stock: 'по прайсу', category: cat, url: `https://${host}/` });
    }
    if (items.length > best.length) best = items;   // лист с товарами самый большой, второй — услуги сервиса (заправка, ремонт)
  }
  return best;
}

export const SOURCES = [
  { host: 'wizard.kg', name: 'Wizard Computers', kind: 'woo' },
  { host: 'ultra.kg', name: 'Ultra', kind: 'bitrix' },
  // itline.kg — тот же Bitrix, но из GitHub Actions 15.12 не отвечал (таймаут соединения). Вернуть, если откроется.
  { host: 'intermedia.kg', name: 'Интермедиа', kind: 'bitrix' },
  { host: 'imarket.kg', name: 'iMarket', kind: 'woo' },
  { host: 'spectr.kg', name: 'Spectr', kind: 'xlsx' },
];

async function post(path, body) {
  const site = (process.env.SITE_URL || '').replace(/\/$/, '');
  const r = await fetch(`${site}${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.INGEST_TOKEN}` },
    body: JSON.stringify(body), signal: AbortSignal.timeout(120000),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${t.slice(0, 200)}`);
  return t;
}

const out = process.argv[2];
const only = (process.env.RETAIL_ONLY || '').split(',').filter(Boolean);
const send = !!(process.env.SITE_URL && process.env.INGEST_TOKEN);
const all = {};
let failed = 0;
// Магазины — параллельно (это разные сайты), внутри одного — последовательно с паузой.
await Promise.all(SOURCES.filter((s) => !only.length || only.includes(s.host)).map(async (s) => {
  const t0 = Date.now();
  try {
    const items = s.kind === 'woo' ? await crawlWoo(s.host) : s.kind === 'xlsx' ? await crawlSpectr(s.host) : await crawlBitrix(s.host);
    all[s.host] = { name: s.name, at: new Date().toISOString(), items };
    console.log(`${s.host}: ${items.length} товаров с ценой за ${Math.round((Date.now() - t0) / 1000)} с`);
    if (!send) for (const it of items.filter((_, i) => i % Math.max(1, Math.floor(items.length / 4)) === 0).slice(0, 4)) console.log(`  пример: ${JSON.stringify(it).slice(0, 300)}`);
    // Слишком мало — вероятно, сайт поменял разметку: старые цены не затираем.
    if (send && items.length >= 50) {
      for (let i = 0; i < items.length; i += 3000)
        console.log(`  → сайт: ${await post('/api/retail', { source: s.host, name: s.name, part: i / 3000, last: i + 3000 >= items.length, items: items.slice(i, i + 3000) })}`);
    } else if (send) { console.log(`  ${s.host}: мало товаров, на сайт не отправляем`); failed++; }
  } catch (e) { console.log(`${s.host}: ошибка ${e.message}`); failed++; }
}));
if (out) writeFileSync(out, JSON.stringify(all));
if (failed) process.exitCode = 0;   // один упавший магазин не валит весь сбор
