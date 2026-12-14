// Подробности по тендерам: лоты, товары (ОКГЗ, кол-во, ТЗ), условия, требования, контакты, регион.
// Берёт с сайта список открытых тендеров без подробностей и отправляет подробности обратно.
// Запуск: SITE_URL=... INGEST_TOKEN=... node collector/details.mjs

import { pathToFileURL } from 'node:url';
import { tzWanted, fetchTz } from './tzfiles.mjs';
import { tradeEnabled, tradeLogin, TRADE } from './trade.mjs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36';
const SITE = (process.env.SITE_URL || '').replace(/\/$/, '');
const TOKEN = process.env.INGEST_TOKEN;
const DEADLINE = Date.now() + (Number(process.env.DETAILS_MINUTES) || 12) * 60e3;

const decode = (s) => (s || '')
  .replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .replace(/[ \t\r]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
const num = (s) => { const v = parseFloat(String(s ?? '').replace(/[\s ]/g, '').replace(',', '.')); return isNaN(v) ? null : v; };

// ---------- регион по адресу / названию ----------
const REGIONS = [
  ['Бишкек', /бишкек/],
  ['Ош', /(^|[^а-я])г\.?\s*ош([^а-я]|$)|город[а-я]* ош([^а-я]|$)|мэрия города ош/],
  ['Чуйская обл.', /чуй|токмок|кант([^а-я]|$)|кара-балт|сокулук|беловодск|аламедин|жайыл|панфилов|кемин|ысык-ата|ысык ата|московск[а-я]+ район|шопоков|орловк|лебединов|новопокров|военно-антонов/],
  ['Иссык-Кульская обл.', /иссык|ысык-к|каракол|балыкч|чолпон|тюп|түп|ак-суу|ак суу|джети-огуз|жети-огуз|тон([^а-я]|$)|боконбаев|кызыл-суу|ананьев|кадамжай/],
  ['Нарынская обл.', /нарын|кочкор|ат-баш|ак-талаа|жумгал|чаек|баетов/],
  ['Таласская обл.', /талас|кара-буур|бакай-ата|манас([^а-я]|$)|покровк/],
  ['Джалал-Абадская обл.', /джалал|жалал|таш-кумыр|кара-куль|кара-көл|майлуу|майли|казарман|тогуз-торо|токтогул|базар-коргон|сузак|ноокен|аксы|ала-бук|чаткал|кербен|массы|кочкор-ата|токтогул/],
  ['Баткенская обл.', /баткен|кызыл-кия|сулюкт|сүлүкт|исфан|лейлек|кадамжай|раззаков/],
  ['Ошская обл.', /ошск|кара-суу|узген|өзгөн|ноокат|алай|гульч|гүлч|чон-алай|кара-кульджа|араван|дароот/],
];
function detectRegion(...texts) {
  const t = texts.filter(Boolean).join(' ').toLowerCase().replace(/ё/g, 'е');
  for (const [name, re] of REGIONS) if (re.test(t)) return name;
  return null;
}

// ---------- http ----------
class Jar {
  constructor() { this.c = {}; }
  take(res) { for (const sc of res.headers.getSetCookie?.() || []) { const [kv] = sc.split(';'); const i = kv.indexOf('='); this.c[kv.slice(0, i).trim()] = kv.slice(i + 1).trim(); } }
  get header() { return Object.entries(this.c).map(([k, v]) => `${k}=${v}`).join('; '); }
}
// Портал иногда отвечает 500/502/503 под нагрузкой (14.12: 230 тендеров без подробностей за прогон) — повторяем с паузой.
async function http(url, { jar, method = 'GET', body, headers = {} } = {}, tries = 2) {
  for (let k = 1; ; k++) {
    const res = await fetch(url, { method, body, headers: { 'User-Agent': UA, ...(jar ? { Cookie: jar.header } : {}), ...headers }, signal: AbortSignal.timeout(60000) });
    jar?.take(res);
    if (res.ok) return res.text();
    if (res.status < 500 || k >= tries) throw new Error(`${url} -> HTTP ${res.status}`);
    await res.arrayBuffer().catch(() => null);
    await new Promise((r) => setTimeout(r, 4000));
  }
}

// ---------- zakupki.gov.kg / zakupki.okmot.kg: страница view.xhtml + раскрытие лотов ----------
// trade.okmot.kg: та же страница тендера в кабинете поставщика (short_info.xhtml), нужен вход — сессия одна на весь прогон.
let tradeJar = null;
let tradeN = 0, tradeErr = 0, govErr = 0, dbg = 0;
async function tradeDetails(extId) {
  tradeN++;
  tradeJar ??= tradeLogin().then((j) => { console.log('trade: вход выполнен'); return j; }, (e) => { console.log('trade:', e.message); throw e; });
  if (tradeN <= 3) console.log('trade: тендер', extId, new Date().toISOString().slice(11, 19));
  try {
    return await jsfDetails('trade.okmot.kg', extId, { jar: await tradeJar, pageUrl: `${TRADE}/sobs/view/bid/short_info.xhtml?id=${extId}` });
  } catch (e) { if (tradeErr++ < 3) console.log('trade: ошибка', extId, String(e.message || e).slice(0, 160)); throw e; }
}

async function jsfDetails(host, extId, opts = {}) {
  const jar = opts.jar || new Jar();
  const pageUrl = opts.pageUrl || `https://${host}/popp/view/order/view.xhtml?id=${extId}`;
  const h = await http(pageUrl, { jar });
  if (dbg++ < 8) console.log('  страница', host, extId, h.length, 'байт');
  if (/\/uac\/|type="password"/.test(h) && host === 'trade.okmot.kg') throw new Error('trade: сессия вышла');
  const fields = {};
  for (const m of h.matchAll(/<span class="label">([^<]+)<\/span>\s*<span class="text">([\s\S]*?)<\/span>\s*<\/div>/g)) fields[decode(m[1])] = decode(m[2]);
  // адрес и телефон организации
  const pick = (label) => { const m = h.match(new RegExp(`<span class="label">${label}<\\/span>\\s*<span class="text">([\\s\\S]*?)<\\/span>`)); return m ? decode(m[1]) : null; };
  const lots = [];
  const tid = (h.match(/id="([\w:]+:lotsTable2?)"/) || [])[1];
  if (tid) {
    const tbody = (h.match(new RegExp(`id="${tid.replace(/:/g, '\\:')}_data"[^>]*>([\\s\\S]*?)<\\/tbody>`)) || [])[1] || '';
    for (const row of tbody.split(/<tr data-ri=/).slice(1)) {
      const cells = [...row.matchAll(/<td role="gridcell"[^>]*>([\s\S]*?)<\/td>/g)].map((c) => {
        const label = decode((c[1].match(/^\s*<span>([\s\S]*?)<\/span>/) || [])[1]);
        return [label, decode(c[1].replace(/^\s*<span>[\s\S]*?<\/span>/, ''))];
      });
      const get = (re) => (cells.find(([l]) => re.test(l)) || [])[1] || null;
      lots.push({ number: get(/^#$/), name: get(/Наименование/), amount: num(get(/Сумма/)), place: get(/Адрес|Место/), period: get(/Срок/), items: [] });
    }
    // раскрываем каждый лот: товары, ОКГЗ, количество, техническая спецификация
    const pos = h.indexOf(`id="${tid}"`);
    const forms = [...h.matchAll(/<form id="([^"]+)"[^>]*action="([^"]+)"/g)].filter((m) => m.index < pos);
    const fm = forms[forms.length - 1];
    const vs = (h.match(/name="javax\.faces\.ViewState"[^>]*value="([^"]+)"/) || [])[1];
    if (fm && vs) {
      const action = new URL(decode(fm[2]), pageUrl).href;
      for (let i = 0; i < Math.min(lots.length, 30); i++) {
        const body = new URLSearchParams({
          [fm[1]]: fm[1], 'javax.faces.ViewState': vs, 'javax.faces.partial.ajax': 'true', 'javax.faces.source': tid,
          'javax.faces.partial.execute': tid, 'javax.faces.partial.render': tid, [`${tid}_rowExpansion`]: 'true',
          [`${tid}_expandedRowIndex`]: String(i), [`${tid}_encodeFeature`]: 'true', [`${tid}_skipChildren`]: 'true',
        });
        try {
          const x = await http(action, { jar, method: 'POST', body, headers: { 'Faces-Request': 'partial/ajax', 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' } });
          const okgzLot = decode((x.match(/Классификатор[^<]*<\/span>\s*<span[^>]*>([\s\S]*?)<\/span>/) || x.match(/Класификатор[^<]*<\/span>\s*<span[^>]*>([\s\S]*?)<\/span>/) || [])[1]);
          const tables = [...x.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/g)].map((m) => m[1]);
          for (const t of tables) {
            const head = [...t.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => decode(m[1]));
            if (!head.some((x) => /Количество/.test(x))) continue;
            const ix = (re) => head.findIndex((x) => re.test(x));
            for (const r of t.split(/<tr>/).slice(2)) {
              const rawCells = [...r.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
              const c = rawCells.map(decode);
              if (!c.length) continue;
              lots[i].items.push({
                okgz: c[ix(/ОКГЗ/)] || null, unit: c[ix(/Единица/)] || null, qty: num(c[ix(/Количество/)]),
                price: ix(/Цена/) >= 0 ? num(c[ix(/Цена/)]) : null, spec: (c[ix(/спецификац/i)] || '').slice(0, 2000) || null,
                files: ix(/файл/i) >= 0 ? jsfLinks(rawCells[ix(/файл/i)] || '', pageUrl) : [],
              });
            }
          }
          if (!lots[i].items.length && okgzLot) lots[i].okgz = okgzLot;
        } catch { /* лот без раскрытия — не страшно */ }
      }
    }
  }
  const quals = [];
  const qt = (h.match(/Квалификационные требования[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/) || [])[1] || '';
  for (const r of qt.split(/<tr>/).slice(1)) {
    const c = [...r.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => decode(m[1]));
    if (c.length >= 3) quals.push({ title: c[1], req: c[2] });
  }
  const orgAddress = pick('Фактический адрес');
  // Файлы на уровне тендера (без служебных — реквизиты, инструкции, договоры отсекаются при скачивании).
  const field = (re) => Object.entries(fields).find(([k]) => re.test(k))?.[1] || null;
  const lotsAt = h.indexOf(`id="${tid}"`);
  const files = jsfLinks(lotsAt > 0 ? h.slice(0, lotsAt) : h, pageUrl);
  return {
    lots, quals, files, cookie: jar.header,
    org_address: orgAddress, org_phone: pick('Рабочий телефон'),
    currency: fields['Валюта предложения поставщика'] || field(/валют/i),
    validity_days: fields['Срок действия предложений поставщиков'] || field(/срок действия (предложени|конкурсн|заяв)/i),
    // На zakupki.okmot.kg поле может называться иначе («…конкурсной заявки») — ищем по смыслу.
    gopp: fields['Гарантийное обеспечение предложения поставщика'] || field(/гарантийн[а-я]* обеспечени[а-я]* (предложени|конкурсн|заявк)|гопп/i)
      || (decode(h).match(/\(ГОПП\)\s*:?\s*([^\n]{1,160})/) || [])[1] || null,
    format: fields['Формат закупок'] || null,
    eval: fields['Способ оценки предложений'] || null,
    region: detectRegion(orgAddress, lots.map((l) => l.place).join(' ')),
  };
}

// Ссылки на файлы портала: popp/download?key=… с непустым ключом.
function jsfLinks(html, base) {
  const out = [];
  for (const m of html.matchAll(/<a[^>]*href="([^"]*(?:popp|sobs)\/download\?key=[^"&]+[^"]*)"[^>]*>([\s\S]*?)<\/a>/g)) {
    const name = decode(m[2]);
    if (name) out.push({ name, url: new URL(m[1].replace(/&amp;/g, '&'), base).href });
  }
  return out;
}

// ---------- goszakupki.okmot.kg: JSON API ----------
const gzFile = (f) => (f && f.file ? { name: f.fileName || 'файл', url: `https://goszakupki.okmot.kg/api/file/c/${f.file}` } : null);
const INCOTERM = (x) => x?.title || x?.data || null;
async function gzDetails(extId) {
  const j = JSON.parse(await http(`https://goszakupki.okmot.kg/api/public_tender/get/${extId}`));
  let org = {};
  try { org = JSON.parse(await http(`https://goszakupki.okmot.kg/api/main/public/company/get/${j.companyId}`)); } catch { /* без контактов */ }
  const lots = (j.lots || []).map((l) => ({
    number: l.number, name: (l.name || '').trim(), amount: l.lotAmount ?? null, place: l.deliveryDetail || null, period: l.deliveryPeriod || null,
    condition: l.deliveryCondition || null, incoterm: INCOTERM(l.incoterm), files: [gzFile(l.file)].filter(Boolean),
    items: (l.products || []).map((p) => ({
      okgz: p.planningDetail?.okgz ? `${p.planningDetail.okgz.codeName} : ${p.planningDetail.okgz.name}` : null,
      unit: p.planningDetail?.measurementUnit?.shortNameRU || p.planningDetail?.measurementUnit?.fullName || null,
      qty: p.count ?? p.planningDetail?.amount ?? null, price: p.price ?? null,
      spec: (p.specifications || p.planningDetail?.description || '').slice(0, 2000) || null,
      files: [gzFile(p.file)].filter(Boolean),
    })),
  }));
  return {
    lots, files: (Array.isArray(j.files) ? j.files : []).map(gzFile).filter(Boolean),
    quals: (j.qualifiers || []).map((q) => ({ title: q.title, req: (q.template || '').trim() })),
    org_address: org.factAddress || org.legalAddress || null, org_phone: org.workPhone || null, org_inn: org.inn || null,
    currency: j.allowOtherCurrency ? 'Сом или иностранная валюта' : 'Кыргызский сом',
    validity_days: j.validnessPeriodOfBid ?? null,
    gopp: j.bidWarranty ? `${j.bidSecurityAmount ?? ''}${j.allowMonetaryValue === 'PERCENT' ? '%' : ''}`.trim() || 'Да' : 'Нет',
    payment: j.paymentAfterAcceptanceBool ? `${j.paymentAfterAcceptance}% после приёмки` : null,
    prepayment: j.advancePaymentBool ? `${j.advancePayment}% аванс` : null,
    guarantee: j.allowGuarantee ? j.guaranteePeriod : null,
    related: j.relatedServiceBool ? j.relatedService : null,
    contact: j.creatorFullName || null,
    region: detectRegion(org.factAddress, org.legalAddress, lots.map((l) => l.place).join(' ')),
  };
}

// ---------- тексты ТЗ из файлов ----------
// Скачиваем только у тендеров, где есть позиции из разделов техники (ОКГЗ 30, 31, 32, 35, 38, 39, 42, 48).
const OUR = /^(30|31|32|35|38|39|42|48)\d{6}/;
async function attachTz(d) {
  const cookie = d.cookie; delete d.cookie;
  d.v = 3;   // 3: файлы позиций из колонки «Детальное описание товара в виде файла»
  const codes = (d.lots || []).flatMap((l) => [l.okgz, ...(l.items || []).map((i) => i.okgz)]).filter(Boolean);
  if (!codes.some((c) => OUR.test(String(c).replace(/^\s+/, '')))) return d;
  const jobs = [];
  for (const l of d.lots || []) {
    for (const it of l.items || []) for (const f of it.files || []) if (tzWanted(f.name)) jobs.push([it, f, 6000]);
    for (const f of l.files || []) if (tzWanted(f.name)) jobs.push([l, f, 15000]);
  }
  for (const f of d.files || []) if (tzWanted(f.name)) jobs.push([d, f, 20000]);
  const seen = new Map();
  for (const [obj, f, limit] of jobs.slice(0, 6)) {
    if (!seen.has(f.url)) seen.set(f.url, await fetchTz(f.url, f.name, { cookie, limit }));
    const text = seen.get(f.url);
    if (text) obj.tz = ((obj.tz ? obj.tz + '\n\n' : '') + text).slice(0, limit);
  }
  return d;
}

const withTimeout = (ms, p) => Promise.race([Promise.resolve(p), new Promise((_, rej) => setTimeout(() => rej(new Error(`дольше ${ms / 1000} с`)), ms).unref())]);

// ---------- запуск ----------
async function main() {
  if (!SITE || !TOKEN) throw new Error('Нужны SITE_URL и INGEST_TOKEN');
  const list = JSON.parse(await http(`${SITE}/api/details?limit=4000`, { headers: { Authorization: `Bearer ${TOKEN}` } }));
  console.log('без подробностей:', list.length);
  const done = [];
  let ok = 0, fail = 0; const fails = {};
  const flush = async () => {
    if (!done.length) return;
    const batch = done.splice(0);
    const r = await fetch(`${SITE}/api/details`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ items: batch }), signal: AbortSignal.timeout(60000) });
    console.log('отправлено', batch.length, r.status);
  };
  const queue = [...list];
  let started = 0;
  // Раз в минуту — признак жизни (если строк нет, процесс завис внутри синхронного кода).
  setInterval(() => console.log('…', new Date().toISOString().slice(11, 19), 'готово', ok, 'ошибок', fail, 'в очереди', queue.length), 60e3).unref();
  const worker = async () => {
    while (queue.length && Date.now() < DEADLINE) {
      const t = queue.shift();
      if (++started <= 15) console.log('→', t.id, new Date().toISOString().slice(11, 19));
      try {
        // Один тендер — не дольше 3 минут (медленный портал не должен держать весь прогон).
        const d = await withTimeout(180e3, t.source === 'goszakupki' ? gzDetails(t.ext_id)
          : t.source === 'gov' ? jsfDetails('zakupki.gov.kg', t.ext_id).catch((e) => {
            if (govErr++ < 3) console.log('gov: ошибка', t.ext_id, String(e.message || e).slice(0, 160));
            return tradeEnabled() ? tradeDetails(t.ext_id) : Promise.reject(e);
          })
          : t.source === 'okmot' ? jsfDetails('zakupki.okmot.kg', t.ext_id) : null);
        if (!d) continue;
        await attachTz(d);
        if (!d.region) d.region = detectRegion(t.org, t.title);
        done.push({ id: t.id, details: d });
        ok++;
      } catch (e) {
        fail++; fails[t.source] = (fails[t.source] || 0) + 1;
        if (fail < 5) console.log('ошибка', t.id, String(e.message || e).slice(0, 120));
      }
      if (done.length >= 100) await flush();
    }
  };
  // Страховка: через DETAILS_MINUTES + 4 мин отправляем собранное и выходим, даже если какой-то запрос завис.
  const hard = setTimeout(async () => { console.log('подробности: время вышло, отправляю собранное'); setTimeout(() => process.exit(0), 90e3); await flush().catch(() => {}); process.exit(0); },
    DEADLINE - Date.now() + 4 * 60e3);
  hard.unref();
  await Promise.all(Array.from({ length: 6 }, worker));
  await flush();
  console.log(`подробности: готово ${ok}, ошибок ${fail} ${JSON.stringify(fails)}, осталось ${queue.length}; через trade.okmot.kg: ${tradeN}, ошибок ${tradeErr}`);
}
// Функции нужны и ежедневной выгрузке для Claude (collector/daily.mjs): main запускаем только при прямом запуске файла.
export { jsfDetails, gzDetails, attachTz, detectRegion };
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch((e) => { console.error(e); process.exitCode = 1; });
