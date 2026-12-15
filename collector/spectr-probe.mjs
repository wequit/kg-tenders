const UA = 'Mozilla/5.0 (compatible; TaptymPriceBot/1.0; +https://taptymm.vercel.app)';
const get = async (u) => { try { const r = await fetch(u, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30000) }); return { s: r.status, url: r.url, t: await r.text(), ct: r.headers.get('content-type'), len: r.headers.get('content-length') }; } catch (e) { return { s: 0, t: '', e: e.message }; } };
const home = await get('https://spectr.kg/');
console.log('home', home.s, home.t.length);
const links = [...new Set([...home.t.matchAll(/href="([^"]+)"/g)].map((m) => m[1]))];
console.log('LINKS:', links.filter((l) => /spectr\.kg|^\//.test(l)).slice(0, 120).join(' '));
console.log('XLS:', links.filter((l) => /xls|price|прайс|dil|дилер/i.test(l)).join(' '));
for (const u of ['https://spectr.kg/?page_id=5', 'https://spectr.kg/dileram/', 'https://spectr.kg/?post_type=product', 'https://spectr.kg/?post_type=product&paged=2', 'https://spectr.kg/product-sitemap.xml', 'https://spectr.kg/sitemap.xml']) {
  const r = await get(u); await new Promise((x) => setTimeout(x, 1500));
  console.log(`\n## ${u} ${r.s} ${r.url} ${r.t.length}b`);
  console.log('xls:', [...new Set([...r.t.matchAll(/href="([^"]+\.(xlsx?|csv)[^"]*)"/gi)].map((m) => m[1]))].join(' '));
  const i = r.t.search(/woocommerce-Price-amount/); if (i > 0) console.log('CARD:', r.t.slice(i - 1500, i + 400).replace(/\s+/g, ' '));
  console.log('paged:', [...new Set([...r.t.matchAll(/paged=(\d+)|\/page\/(\d+)/g)].map((m) => m[1] || m[2]))].join(','), 'results:', (r.t.match(/woocommerce-result-count[^<]*<[^>]*>?[^<]{0,80}/) || [''])[0].replace(/\s+/g, ' '));
  if (/sitemap/.test(u)) console.log('locs:', (r.t.match(/<loc>/g) || []).length, r.t.slice(0, 600));
}
