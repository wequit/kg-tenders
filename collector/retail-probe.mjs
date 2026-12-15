// Разовая проверка 3: разметка списков товаров (Bitrix) и поля Store API.
const UA = 'Mozilla/5.0 (compatible; TaptymPriceBot/0.1; +https://taptymm.vercel.app)';
const get = async (url) => {
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/json,*/*' }, redirect: 'follow', signal: AbortSignal.timeout(25000) });
    return { s: r.status, url: r.url, t: await r.text(), h: Object.fromEntries(r.headers) };
  } catch (e) { return { s: 0, url, t: '', e: String(e.cause?.code || e.message).slice(0, 60) }; }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const strip = (s) => s.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/\s+/g, ' ');
const PRICE = /(\d{1,3}(?:[  ]?\d{3})+|\d{3,7})(?:[.,]\d{2})?\s*(?:<[^>]{0,80}>\s*){0,3}(сом|с\.|c\.)/i;
for (const [site, sec] of [['itline.kg', '/catalog/periferiya_i_aksessuary/'], ['ultra.kg', '/catalog/printery-i-mfu_1/'], ['intermedia.kg', '/catalog/monitory/']]) {
  const r = await get(`https://${site}${sec}`);
  const t = strip(r.t);
  console.log(`\n##### ${site}${sec} ${r.s} ${r.t.length}b`);
  const i = t.search(PRICE);
  console.log('CARD: ' + t.slice(Math.max(0, i - 1800), i + 700));
  console.log('PAGEN: ' + [...new Set([...r.t.matchAll(/[?&](PAGEN_\d+=\d+)/g)].map((m) => m[1]))].join(' '));
  console.log('counts: ' + (t.match(/(найдено|товаров|всего)[^<]{0,40}\d+/gi) || []).slice(0, 5).join(' | '));
  const subs = [...new Set([...r.t.matchAll(new RegExp(`href="(${sec.replace(/[/]/g, '\\/')}[a-z0-9_\\-]+\\/)"`, 'g'))].map((m) => m[1]))];
  console.log('subsections: ' + subs.join(' '));
  await sleep(2000);
}
for (const site of ['wizard.kg', 'imarket.kg']) {
  const r = await get(`https://${site}/wp-json/wc/store/v1/products?per_page=2&page=7`);
  console.log(`\n##### ${site} store ${r.s}`);
  try { console.log(JSON.stringify(JSON.parse(r.t)[0]).slice(0, 2500)); } catch { console.log(r.t.slice(0, 200)); }
  await sleep(2000);
}
