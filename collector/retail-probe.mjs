// Разовая проверка: какие сайты магазинов Бишкека отдают цены и наличие без входа и что разрешает robots.txt.
const HOSTS = (process.env.HOSTS || `enter.kg softech.kg wizard.kg itline.kg intermedia.kg itcenter.kg delta.kg spectr.kg teknomir.kg onbir.kg
technopolis.kg asiastore.kg gudini.kg sulpak.kg kivano.kg zet.kg ultra.kg svetofor.kg bt.kg afreestore.com.kg 220volt.kg imarket.kg
technodom.kg alser.kg mega.kg`).split(/\s+/).filter(Boolean);
const UA = 'Mozilla/5.0 (compatible; TaptymPriceBot/0.1; +https://taptymm.vercel.app)';
const get = async (url) => {
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,*/*' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
    const t = await r.text();
    return { s: r.status, url: r.url, t };
  } catch (e) { return { s: 0, url, t: '', e: String(e.cause?.code || e.message).slice(0, 60) }; }
};
const PRICE = /(\d{1,3}(?:[   ]?\d{3})+|\d{3,7})(?:[.,]\d{2})?\s*(?:<[^>]{0,80}>\s*){0,3}(сом|с\.|c\.|kgs|⃀|сомов)/gi;
const markers = (t) => ['bitrix', 'woocommerce', 'wp-content', 'opencart', 'route=product', 'tilda', '__next', 'nuxt', 'shopify', 'insales', 'joomla', 'modx', 'ld+json', '"offers"', 'availability', 'в наличии', 'нет в наличии', 'в корзину']
  .filter((m) => t.toLowerCase().includes(m)).join(',');
const SEARCH = ['/search/?q=pantum', '/search?q=pantum', '/?s=pantum&post_type=product', '/index.php?route=product/search&search=pantum', '/catalog/?q=pantum', '/search?query=pantum', '/search/?query=pantum'];
for (const h of HOSTS) {
  const base = `https://${h}`;
  const home = await get(base + '/');
  console.log(`\n===== ${h}: home ${home.s} ${home.e || ''} ${home.url} ${home.t.length}b [${markers(home.t)}] prices=${(home.t.match(PRICE) || []).length}`);
  if (!home.s) continue;
  const rb = await get(base + '/robots.txt');
  if (rb.s === 200 && !/<html/i.test(rb.t)) console.log('robots:\n  ' + rb.t.split('\n').filter((l) => /^(user-agent|disallow|allow|crawl-delay|sitemap)/i.test(l.trim())).slice(0, 30).join('\n  '));
  else console.log('robots: ' + rb.s);
  const sm = await get(base + '/sitemap.xml');
  console.log(`sitemap.xml ${sm.s} locs=${(sm.t.match(/<loc>/g) || []).length} ${sm.t.match(/<loc>([^<]+)/g)?.slice(0, 3).join(' ') || ''}`);
  for (const p of SEARCH) {
    const r = await get(base + p);
    const n = (r.t.match(/pantum/gi) || []).length, pr = (r.t.match(PRICE) || []);
    if (r.s === 200 && n > 2) {
      console.log(`search ${p} -> ${r.s} ${r.url} ${r.t.length}b pantum=${n} prices=${pr.length} ex=${pr.slice(0, 4).map((x) => x.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ')).join(' | ')} [${markers(r.t)}]`);
      const ld = r.t.match(/<script[^>]*ld\+json[^>]*>([\s\S]{0,400})/); if (ld) console.log('  ld: ' + ld[1].replace(/\s+/g, ' '));
      break;
    }
  }
  await new Promise((r) => setTimeout(r, 1500));
}
