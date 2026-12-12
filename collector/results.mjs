// Итоги завершённых тендеров: победитель, планируемая сумма лота, цена победителя и договора.
// Источники: «Все договоры» на zakupki.gov.kg и zakupki.okmot.kg (JSF), список договоров goszakupki.okmot.kg (JSON).
// Запуск: SITE_URL=... INGEST_TOKEN=... node collector/results.mjs [gov|okmot|goszakupki]
// Первый раз берёт последние DAYS дней, дальше продолжает с последней даты на сайте (минус запас).

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36';
const SITE = (process.env.SITE_URL || '').replace(/\/$/, '');
const TOKEN = process.env.INGEST_TOKEN;
const DAYS = Number(process.env.RESULTS_DAYS || 60);
const BACK = 4; // дней запаса при продолжении: договоры подписывают с опозданием

const decode = (s) => (s || '')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();
const num = (s) => { const v = parseFloat(String(s ?? '').replace(/[\s ]/g, '').replace(',', '.')); return isNaN(v) ? null : v; };
const day = (iso, back) => new Date(Date.parse(iso) - back * 864e5).toISOString().slice(0, 10);

class Jar {
  constructor() { this.c = {}; }
  take(res) {
    const list = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const sc of list) { const [kv] = sc.split(';'); const i = kv.indexOf('='); this.c[kv.slice(0, i).trim()] = kv.slice(i + 1).trim(); }
  }
  get header() { return Object.entries(this.c).map(([k, v]) => `${k}=${v}`).join('; '); }
}
async function get(url, jar, opts = {}) {
  for (let hop = 0; hop < 8; hop++) {
    const res = await fetch(url, { ...opts, headers: { 'User-Agent': UA, ...(jar ? { Cookie: jar.header } : {}), ...(opts.headers || {}) }, redirect: 'manual', signal: AbortSignal.timeout(180000) });
    jar?.take(res);
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) { url = new URL(loc, url).href; opts = { headers: opts.headers }; continue; }
    if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
    return res.text();
  }
  throw new Error(`${url}: слишком много редиректов`);
}
async function site(method, body) {
  const res = await fetch(`${SITE}/api/results`, {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` }, body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`site ${method} ${res.status}: ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

// ---------- zakupki.gov.kg / zakupki.okmot.kg: «Все договоры» ----------
async function jsfResults(source, host, since) {
  const base = `https://${host}/popp/view/order/winners.xhtml`;
  const jar = new Jar();
  const html = await get(base, jar);
  const tid = (html.match(/id="([\w:]*table)"[^>]*class="ui-datatable/) || html.match(/id="([\w:]*table)"/) || [])[1];
  if (!tid) throw new Error(`${host}: не нашёл таблицу договоров`);
  const formId = (html.match(new RegExp(`<form id="([^"]+)"[^>]*>(?:(?!</form>)[\\s\\S])*id="${tid}"`)) || [])[1] || tid.split(':')[0];
  const action = new URL(decode((html.match(new RegExp(`<form id="${formId}"[^>]*action="([^"]+)"`)) || [])[1]), base).href;
  const vs = (html.match(/name="javax\.faces\.ViewState"[^>]*value="([^"]+)"/) || html.match(/value="([^"]+)"[^>]*name="javax\.faces\.ViewState"/) || [])[1];
  const out = [];
  for (let first = 0; first < 40000; first += 500) {
    const body = new URLSearchParams({
      [formId]: formId, 'javax.faces.ViewState': vs,
      'javax.faces.partial.ajax': 'true', 'javax.faces.source': tid,
      'javax.faces.partial.execute': tid, 'javax.faces.partial.render': tid,
      [`${tid}_pagination`]: 'true', [`${tid}_first`]: String(first), [`${tid}_rows`]: '500', [`${tid}_encodeFeature`]: 'true',
    });
    const x = await get(action, jar, { method: 'POST', body, headers: { 'Faces-Request': 'partial/ajax', 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' } });
    const rows = x.split(/<tr data-ri=/).slice(1);
    if (!rows.length) break;
    let lastDate = null;
    for (const r of rows) {
      const raw = [...r.matchAll(/<td role="gridcell"[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1].replace(/^\s*<span>[^<]*<\/span>/, ''));
      if (raw.length < 10) continue;
      const parts = (s) => s.split(/<br\s*\/?>\s*<br\s*\/?>/).map(decode).filter(Boolean);
      const [, numberC, titleC, winnerC, lotsC, limC, bidC, conC, , dateC] = raw;
      const number = decode(numberC);
      const signed = (decode(dateC).match(/\d{4}-\d\d-\d\d/) || [])[0] || null;
      if (signed) lastDate = signed;
      const lots = parts(lotsC), lim = parts(limC), bid = parts(bidC), con = parts(conC);
      lots.forEach((l, i) => {
        const m = l.match(/^([A-Za-z]?\d[\w-]*)\s*:\s*([\s\S]*)$/);
        out.push({
          source, number, lot: m ? m[1] : String(i + 1), lot_name: (m ? m[2] : l).slice(0, 400), title: decode(titleC).slice(0, 400),
          org: null, tender_ext: null, winner: decode(winnerC).slice(0, 300), limit_amt: num(lim[i]), bid: num(bid[i]), contract: num(con[i]), signed,
        });
      });
    }
    if (lastDate && lastDate < since) break;
  }
  return out.filter((r) => !r.signed || r.signed >= since);
}

// ---------- goszakupki.okmot.kg: список договоров одним запросом ----------
async function goszakupkiResults(since) {
  const j = JSON.parse(await get('https://goszakupki.okmot.kg/api/public_contract/list?page=0&size=20000'));
  const out = [];
  for (const c of j.content || []) {
    const signed = (c.dateContract || '').slice(0, 10) || null;
    if (signed && signed < since) continue;
    for (const l of c.list || []) {
      out.push({
        source: 'goszakupki', number: String(c.tenderNumber || c.tenderId), lot: String(l.lotNumber || '1'), lot_name: (l.lotName || '').trim().slice(0, 400),
        title: (c.tenderName || '').trim().slice(0, 400), org: null, tender_ext: c.tenderId || null, winner: (c.companyName || '').trim().slice(0, 300),
        limit_amt: num(l.lotAmount), bid: num(l.bidAmount), contract: num(l.contractAmount), signed,
      });
    }
  }
  return out;
}
// Заказчик тендера goszakupki (в списке договоров его нет).
async function goszakupkiOrgs(ids) {
  const out = [];
  let i = 0;
  const worker = async () => {
    while (i < ids.length) {
      const id = ids[i++];
      try {
        const t = JSON.parse(await get(`https://goszakupki.okmot.kg/api/public_tender/get/${id}`));
        if (t.companyName) out.push({ tender_ext: id, org: String(t.companyName).trim() });
      } catch { /* пропускаем, возьмём в следующий раз */ }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return out;
}

// ---------- запуск ----------
if (!SITE || !TOKEN) { console.log('нужны SITE_URL и INGEST_TOKEN'); process.exit(1); }
const state = await site('GET');
const only = process.argv.slice(2);
// Продолжаем с последней даты, только если глубина DAYS уже набрана; иначе (первый раз или прерванный прогон) — всё за DAYS дней.
const full = day(new Date().toISOString(), DAYS);
const since = (src) => {
  const l = state.last?.[src];
  return l?.date && l.min && l.min <= day(new Date().toISOString(), DAYS - 3) ? day(l.date, BACK) : full;
};
const sources = {
  gov: () => jsfResults('gov', 'zakupki.gov.kg', since('gov')),
  okmot: () => jsfResults('okmot', 'zakupki.okmot.kg', since('okmot')),
  goszakupki: () => goszakupkiResults(since('goszakupki')),
};
let failed = false;
for (const [name, fn] of Object.entries(sources)) {
  if (only.length && !only.includes(name)) continue;
  const t0 = Date.now();
  try {
    const rows = await fn();
    let filled = 0;
    for (let i = 0; i < rows.length; i += 1000) filled += (await site('POST', { rows: rows.slice(i, i + 1000) })).filled;
    console.log(name, JSON.stringify({ since: since(name), lots: rows.length, org_from_tenders: filled, sec: Math.round((Date.now() - t0) / 1000) }));
  } catch (e) {
    failed = true;
    console.log(name, 'ошибка', String(e.message || e));
  }
}
if (!only.length || only.includes('goszakupki')) {
  try {
    const { need_org = [] } = await site('GET');
    const orgs = await goszakupkiOrgs(need_org);
    if (orgs.length) await site('POST', { orgs });
    console.log('goszakupki заказчики', need_org.length, '→', orgs.length);
  } catch (e) { console.log('заказчики goszakupki: ошибка', String(e.message || e)); }
}
if (failed) process.exitCode = 1;
