// Разовая проверка 2: как удобнее брать цены у подходящих магазинов (Store API WooCommerce, sitemap Bitrix, разделы каталога).
const UA = 'Mozilla/5.0 (compatible; TaptymPriceBot/0.1; +https://taptymm.vercel.app)';
const get = async (url) => {
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/json,*/*' }, redirect: 'follow', signal: AbortSignal.timeout(25000) });
    return { s: r.status, url: r.url, t: await r.text(), h: Object.fromEntries(r.headers) };
  } catch (e) { return { s: 0, url, t: '', e: String(e.cause?.code || e.message).slice(0, 60) }; }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cut = (s, n = 600) => s.replace(/\s+/g, ' ').slice(0, n);
console.log('\n##### enter.kg robots full');
console.log((await get('https://enter.kg/robots.txt')).t.slice(0, 1500));
for (const h of ['wizard.kg', 'spectr.kg', 'teknomir.kg', 'imarket.kg']) {
  const r = await get(`https://${h}/wp-json/wc/store/v1/products?per_page=3&search=pantum`);
  console.log(`\n##### ${h} store api ${r.s} total=${r.h?.['x-wp-total']} pages=${r.h?.['x-wp-totalpages']} ${r.e || ''}`);
  try { const j = JSON.parse(r.t); for (const p of j.slice(0, 3)) console.log(`  ${p.name} | sku=${p.sku} | ${p.prices?.price} ${p.prices?.currency_code} minor=${p.prices?.currency_minor_unit} | stock=${p.is_in_stock} ${p.stock_availability?.text || ''} | ${p.permalink}`); } catch { console.log('  ' + cut(r.t, 300)); }
  const all = await get(`https://${h}/wp-json/wc/store/v1/products?per_page=1`);
  console.log(`  всего товаров: ${all.h?.['x-wp-total']}`);
  await sleep(2000);
}
// Bitrix: sitemap iblock → товары, страница товара и раздел каталога
for (const [h, sm] of [['itline.kg', 'https://itline.kg/sitemap.xml'], ['ultra.kg', 'https://ultra.kg/sitemap.xml'], ['intermedia.kg', 'https://intermedia.kg/sitemap.xml']]) {
  console.log(`\n##### ${h}`);
  const idx = await get(sm);
  const subs = [...idx.t.matchAll(/<loc>([^<]+)/g)].map((m) => m[1]);
  let prod = [];
  for (const s of subs.filter((x) => /iblock/.test(x)).slice(0, 8)) {
    const r = await get(s.replace('http://www.', 'https://'));
    const locs = [...r.t.matchAll(/<loc>([^<]+)/g)].map((m) => m[1]);
    console.log(`  ${s} ${r.s} locs=${locs.length} e.g. ${locs.slice(0, 2).join(' ')} ${locs.slice(-1)}`);
    if (locs.length > prod.length) prod = locs;
    await sleep(1500);
  }
  const u = prod[Math.floor(prod.length / 2)];
  if (u) {
    const p = await get(u.replace('http://www.', 'https://'));
    const ld = p.t.match(/"offers"[\s\S]{0,400}/);
    const meta = [...p.t.matchAll(/itemprop="(price|priceCurrency|availability|name|sku)"[^>]*content="([^"]*)"/g)].map((m) => `${m[1]}=${m[2]}`).join(' ');
    console.log(`  product ${u} ${p.s} ${p.t.length}b meta: ${meta}\n  offers: ${ld ? cut(ld[0], 300) : '-'}`);
  }
  await sleep(1500);
}
// разделы каталога: страница списка с ценами
for (const u of ['https://itline.kg/catalog/', 'https://ultra.kg/catalog/', 'https://intermedia.kg/catalog/', 'https://spectr.kg/shop/']) {
  const r = await get(u);
  const links = [...new Set([...r.t.matchAll(/href="(\/catalog\/[a-z0-9_\-]+\/)"/g)].map((m) => m[1]))];
  console.log(`\n##### ${u} ${r.s} ${r.t.length}b sections=${links.length} ${links.slice(0, 15).join(' ')}`);
  await sleep(1500);
}
