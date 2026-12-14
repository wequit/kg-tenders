// Сборщик открытых тендеров со всех порталов КР.
// Запуск: node collector/collect.mjs            -> печатает сводку и сохраняет tenders.json
//         SITE_URL=https://... INGEST_TOKEN=... node collector/collect.mjs  -> ещё и отправляет на сайт
// Нужен Node 18+ (встроенный fetch). Зависимостей нет.

import { writeFileSync } from 'node:fs';
import { tradeEnabled, tradeLogin, collectTrade } from './trade.mjs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36';
const NOW = Date.now();

// ---------- общие помощники ----------
const decode = (s) => (s || '')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();

// "11.12.2026 12:55" (время Бишкека, UTC+6) -> ISO
function ruDate(s) {
  const m = s && s.match(/(\d\d)\.(\d\d)\.(\d{4})(?:\s+(\d\d):(\d\d))?/);
  if (!m) return null;
  return new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4] || '00'}:${m[5] || '00'}:00+06:00`).toISOString();
}
// "2026-12-15 11:00:00" или "2026-12-15" (Бишкек) -> ISO
function isoDate(s) {
  const m = s && s.match(/(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d):(\d\d))?/);
  if (!m) return null;
  return new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4] || '00'}:${m[5] || '00'}:00+06:00`).toISOString();
}
const num = (s) => { const v = parseFloat(String(s ?? '').replace(/[\s ]/g, '').replace(',', '.')); return isNaN(v) ? null : v; };
const isOpen = (t) => t.deadline && Date.parse(t.deadline) > NOW;
// Заказчики всех просмотренных тендеров (и закрытых): нужны для истории итогов (/api/results).
const ORGS = [];

class Jar {
  constructor() { this.c = {}; }
  take(res) {
    const list = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const sc of list) { const [kv] = sc.split(';'); const i = kv.indexOf('='); this.c[kv.slice(0, i).trim()] = kv.slice(i + 1).trim(); }
  }
  get header() { return Object.entries(this.c).map(([k, v]) => `${k}=${v}`).join('; '); }
}

async function get(url, jar, opts = {}) {
  // Редиректы обрабатываем сами, чтобы не терять куки из промежуточных ответов (вход гостем на tenders.kg).
  for (let hop = 0; hop < 8; hop++) {
    const res = await fetch(url, { ...opts, headers: { 'User-Agent': UA, ...(jar ? { Cookie: jar.header } : {}), ...(opts.headers || {}) }, redirect: 'manual', signal: AbortSignal.timeout(120000) });
    jar?.take(res);
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      url = new URL(loc, url).href;
      opts = { headers: opts.headers };
      continue;
    }
    if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
    return res.text();
  }
  throw new Error(`${url}: слишком много редиректов`);
}

// ---------- zakupki.gov.kg и zakupki.okmot.kg (одна платформа JSF/PrimeFaces) ----------
async function collectJsf(source, host, maxDays) {
  const base = `https://${host}/popp/view/order/list.xhtml`;
  const jar = new Jar();
  const html = await get(base, jar);
  const tid = (html.match(/id="([\w:]+:table)"/) || [])[1];
  if (!tid) throw new Error(`${host}: не нашёл таблицу`);
  const formId = tid.split(':')[0];
  const action = new URL(decode((html.match(new RegExp(`<form id="${formId}"[^>]*action="([^"]+)"`)) || [])[1]), base).href;
  const vs = (html.match(/name="javax\.faces\.ViewState"[^>]*value="([^"]+)"/) || html.match(/value="([^"]+)"[^>]*name="javax\.faces\.ViewState"/) || [])[1];
  const stopAt = NOW - maxDays * 864e5;
  const out = [];
  const seen = new Set();
  for (let first = 0; first < 60000; first += 500) {
    const body = new URLSearchParams({
      [formId]: formId, 'javax.faces.ViewState': vs,
      'javax.faces.partial.ajax': 'true', 'javax.faces.source': tid,
      'javax.faces.partial.execute': tid, 'javax.faces.partial.render': tid,
      [`${tid}_pagination`]: 'true', [`${tid}_first`]: String(first), [`${tid}_rows`]: '500', [`${tid}_encodeFeature`]: 'true',
    });
    const x = await get(action, jar, { method: 'POST', body, headers: { 'Faces-Request': 'partial/ajax', 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' } });
    const rows = x.split(/<tr data-ri=/).slice(1);
    if (!rows.length) break;
    let lastPub = null;
    for (const r of rows) {
      const cells = [...r.matchAll(/<td role="gridcell"[^>]*>([\s\S]*?)<\/td>/g)].map((m) => decode(m[1].replace(/^\s*<span>[^<]*<\/span>/, '')));
      const id = (r.match(/view\.xhtml\?id=(\d+)/) || r.match(/data-rk="(\d+)"/) || [])[1];
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const t = {
        source, ext_id: id, number: cells[0], org: cells[1], kind: cells[2], title: cells[3], method: cells[5],
        amount: num(cells[6]), published_at: ruDate(cells[7]), deadline: ruDate(cells[8]), category: null, region: null,
        url: `https://${host}/popp/view/order/view.xhtml?id=${id}`,
      };
      lastPub = t.published_at;
      if (t.number && t.org) ORGS.push({ source, number: t.number, org: t.org });
      if (isOpen(t)) out.push(t);
    }
    if (lastPub && Date.parse(lastPub) < stopAt) break;
  }
  return out;
}

// ---------- goszakupki.okmot.kg (новый госпортал, JSON API) ----------
const GZ_KIND = { PRODUCT: 'Товары', SERVICE: 'Услуги', WORK: 'Работы', CONSULTING: 'Консультационные услуги' };
const GZ_METHOD = { REQUEST_FOR_QUOTATION: 'Запрос котировок' };
async function collectGoszakupki() {
  const out = [];
  for (let page = 0; page < 50; page++) {
    const j = JSON.parse(await get(`https://goszakupki.okmot.kg/api/public_tender/published?first=${page}&rows=1000`));
    for (const x of j.content) {
      const t = {
        source: 'goszakupki', ext_id: x.id, number: x.number, org: x.companyName, kind: GZ_KIND[x.type] || x.type,
        title: (x.name || '').trim(), method: GZ_METHOD[x.method] || x.method, amount: num(x.amount), published_at: isoDate(x.datePublished),
        deadline: isoDate(x.dateContest), category: null, region: null, url: `https://goszakupki.okmot.kg/public/order/view/${x.id}`,
      };
      if (isOpen(t)) out.push(t);
    }
    if (j.last || !j.content.length) break;
  }
  return out;
}

// ---------- tenders.kg (коммерческие и донорские, гостевой список) ----------
async function collectTendersKg() {
  // Сначала «войти как гость» (menu.php), иначе список пустой.
  const jar = new Jar();
  await get('https://tenders.kg/menu.php', jar);
  const out = [];
  const seenKeys = new Set();
  let lastHtml = '';
  for (let page = 1; page <= 20; page++) {
    const html = await get('https://tenders.kg/Announcements_list.php?f=' + encodeURIComponent('(status~equals~published)') + `&pagesize=500&goto=${page}`, jar);
    lastHtml = html;
    const val = (rid, f) => { const m = html.match(new RegExp(`id="edit${rid}_${f}" val="([^"]*)"`)); if (!m) return null; const v = decode(m[1]); return /^".*"$/.test(v) && f === 'Category' ? v.slice(1, -1) : v; };
    const ids = [...new Set([...html.matchAll(/id="edit(\d+)_Header"/g)].map((m) => m[1]))];
    let added = 0;
    for (const rid of ids) {
      const key = (html.match(new RegExp(`id="edit${rid}_Header"[^>]*>\\s*<a href="Announcements_view\\.php\\?editid1=(\\d+)"`)) || [])[1];
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key); added++;
      const t = {
        source: 'tenders.kg', ext_id: key, number: '№' + key, org: val(rid, 'Organization'), kind: null,
        title: val(rid, 'Header'), method: val(rid, 'AnnouncementType'), amount: null,
        published_at: isoDate(val(rid, 'PublishDate')), deadline: isoDate(val(rid, 'Deadline')),
        category: val(rid, 'Category'), region: val(rid, 'Location'), url: `https://tenders.kg/Announcements_view.php?editid1=${key}`,
      };
      if (isOpen(t)) out.push(t);
    }
    if (!added || ids.length < 500) break;
  }
  if (!seenKeys.size) throw new Error(`tenders.kg: список пустой (${lastHtml.length} байт, ${decode((lastHtml.match(/<title>([\s\S]*?)<\/title>/) || [])[1]).slice(0, 60)}; ${decode((lastHtml.match(/Показано[^<]{0,40}/) || [''])[0])})`);
  return out;
}

// ---------- запуск ----------
const sources = {
  'zakupki.gov.kg': () => collectJsf('gov', 'zakupki.gov.kg', 60),
  'zakupki.okmot.kg': () => collectJsf('okmot', 'zakupki.okmot.kg', 90),
  'goszakupki.okmot.kg': collectGoszakupki,
  'tenders.kg': collectTendersKg,
  // Кабинет поставщика: те же тендеры, что zakupki.gov.kg (те же id). Нужен, когда старый портал падает. Только с логином.
  ...(tradeEnabled() ? { 'trade.okmot.kg': async () => collectTrade(await tradeLogin(), 60) } : {}),
};
const only = process.argv.slice(2);
const all = [];
const report = {};
for (const [name, fn] of Object.entries(sources)) {
  if (only.length && !only.some((o) => name.includes(o))) continue;
  const t0 = Date.now();
  try {
    const rows = await fn();
    all.push(...rows);
    report[name] = { open: rows.length, sec: Math.round((Date.now() - t0) / 1000) };
  } catch (e) {
    report[name] = { error: String(e.message || e) };
  }
  console.log(name, JSON.stringify(report[name]));
}
// Один тендер с двух порталов (gov и trade.okmot.kg) — одна запись: первая найденная (zakupki.gov.kg собирается раньше).
{
  const seen = new Set();
  const uniq = all.filter((t) => { const k = `${t.source}:${t.ext_id}`; if (seen.has(k)) return false; seen.add(k); return true; });
  if (uniq.length !== all.length) console.log('дубли gov/trade убраны:', all.length - uniq.length);
  all.splice(0, all.length, ...uniq);
}
writeFileSync('tenders.json', JSON.stringify(all, null, 1));

if (process.env.SITE_URL && process.env.INGEST_TOKEN) {
  for (let i = 0; i < all.length; i += 500) {
    const res = await fetch(process.env.SITE_URL.replace(/\/$/, '') + '/api/ingest', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.INGEST_TOKEN}` },
      body: JSON.stringify({ tenders: all.slice(i, i + 500), report: i === 0 ? report : undefined }),
    });
    console.log('отправка', i, res.status, await res.text());
  }
}
if (process.env.SITE_URL && process.env.INGEST_TOKEN && ORGS.length) {
  try {
    for (let i = 0; i < ORGS.length; i += 3000) {
      const res = await fetch(process.env.SITE_URL.replace(/\/$/, '') + '/api/results', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.INGEST_TOKEN}` },
        body: JSON.stringify({ norgs: ORGS.slice(i, i + 3000) }),
      });
      console.log('заказчики для итогов', i, res.status, (await res.text()).slice(0, 120));
    }
  } catch (e) { console.log('заказчики для итогов: ошибка', String(e.message || e)); }
}
if (Object.values(report).some((r) => r.error)) process.exitCode = 1;
