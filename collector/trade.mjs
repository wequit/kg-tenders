// trade.okmot.kg — новый кабинет поставщика для госзакупок (те же тендеры и те же id, что на zakupki.gov.kg).
// Без входа портал ничего не показывает, поэтому сборщик входит логином поставщика из секретов GitHub:
//   TRADE_LOGIN, TRADE_PASSWORD (Settings → Environments → INGEST_TOKEN → Environment secrets).
// Тендеры сохраняются как source 'gov' с тем же ext_id — дублей с zakupki.gov.kg нет.

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36';
export const TRADE = 'https://trade.okmot.kg';
export const tradeEnabled = () => !!(process.env.TRADE_LOGIN && process.env.TRADE_PASSWORD);

const decode = (s) => (s || '')
  .replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .replace(/[ \t\r]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`, 'i')); return m ? decode(m[1]) : null; };

export class Jar {
  constructor() { this.c = {}; }
  take(res) { for (const sc of res.headers.getSetCookie?.() || []) { const [kv] = sc.split(';'); const i = kv.indexOf('='); this.c[kv.slice(0, i).trim()] = kv.slice(i + 1).trim(); } }
  get header() { return Object.entries(this.c).map(([k, v]) => `${k}=${v}`).join('; '); }
}

// Запрос с ручными редиректами (куки из промежуточных ответов не теряются). Возвращает текст и конечный адрес.
let reqN = 0;
export async function req(url, jar, opts = {}) {
  for (let hop = 0; hop < 10; hop++) {
    const res = await fetch(url, { ...opts, headers: {
      'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.8',
      ...(jar ? { Cookie: jar.header } : {}), ...(opts.headers || {}) }, redirect: 'manual', signal: AbortSignal.timeout(90000) });
    jar?.take(res);
    // Первые запросы — в журнал (только адрес и код ответа, без кук и данных формы).
    if (reqN++ < 12) console.log('trade:', opts.method || 'GET', new URL(url).pathname, res.status);
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) { url = new URL(loc, url).href; opts = {}; continue; }
    if (!res.ok) {
      // Текст ошибки портала — чтобы понять причину по журналу (без кук и паролей).
      const body = (await res.text().catch(() => '')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
      throw new Error(`${url} -> HTTP ${res.status}${body ? `: ${body}` : ''}`);
    }
    return { text: await res.text(), url };
  }
  throw new Error(`${url}: слишком много редиректов`);
}
const isLogin = (r) => /\/uac\//.test(r.url) || /type="password"/i.test(r.text);
const ajaxHeaders = { 'Faces-Request': 'partial/ajax', 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' };

// Вход: открываем страницу входа, заполняем форму с полем пароля (все скрытые поля как есть) и отправляем.
// Если JSF-кнопка ajax-овая, пробуем и ajax-отправку. Логин и пароль в журнал не пишутся.
export async function tradeLogin() {
  if (!tradeEnabled()) throw new Error('нет TRADE_LOGIN / TRADE_PASSWORD');
  const jar = new Jar();
  const page = await req(`${TRADE}/sobs/view/bid/search.xhtml`, jar);
  if (!isLogin(page)) return jar;   // вдруг вход не нужен
  const forms = [...page.text.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/gi)].map((m) => m[0]);
  const form = forms.find((f) => /type="password"/i.test(f));
  if (!form) throw new Error(`trade: на странице входа нет формы с паролем (${page.url})`);
  if (/captcha|recaptcha|g-recaptcha/i.test(form)) throw new Error('trade: на странице входа капча — автоматический вход невозможен');
  const formTag = form.match(/<form\b[^>]*>/i)[0];
  const formId = attr(formTag, 'id') || attr(formTag, 'name');
  const action = new URL(attr(formTag, 'action') || page.url, page.url).href;
  const body = new URLSearchParams();
  let user = null, pass = null;
  for (const m of form.matchAll(/<input\b[^>]*>/gi)) {
    const tag = m[0], name = attr(tag, 'name'), type = (attr(tag, 'type') || 'text').toLowerCase();
    if (!name) continue;
    if (type === 'password') { pass = name; continue; }
    if (['text', 'email', 'tel'].includes(type) && !user) { user = name; continue; }
    if (['checkbox', 'radio'].includes(type) && !/checked/i.test(tag)) continue;
    if (['submit', 'button', 'image', 'file'].includes(type)) continue;
    body.set(name, attr(tag, 'value') || '');
  }
  if (!user || !pass) throw new Error('trade: не нашёл поля логина и пароля');
  body.set(user, process.env.TRADE_LOGIN);
  body.set(pass, process.env.TRADE_PASSWORD);
  if (formId && !body.has(formId)) body.set(formId, formId);
  const btn = [...form.matchAll(/<(button|input)\b[^>]*type="submit"[^>]*>/gi)].map((m) => m[0])[0]
    || [...form.matchAll(/<button\b[^>]*>/gi)].map((m) => m[0])[0];
  const btnName = btn && (attr(btn, 'name') || attr(btn, 'id'));
  // 1) обычная отправка формы
  const plain = new URLSearchParams(body); if (btnName) plain.set(btnName, attr(btn, 'value') || btnName);
  let r = await req(action, jar, { method: 'POST', body: plain, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  let check = await req(`${TRADE}/sobs/view/bid/search.xhtml`, jar);
  if (!isLogin(check)) return jar;
  // 2) ajax-отправка PrimeFaces (p:commandButton)
  if (btnName) {
    const ax = new URLSearchParams(body);
    ax.set('javax.faces.partial.ajax', 'true'); ax.set('javax.faces.source', btnName); ax.set('javax.faces.partial.execute', '@all');
    ax.set('javax.faces.partial.render', '@all'); ax.set(btnName, btnName);
    r = await req(action, jar, { method: 'POST', body: ax, headers: ajaxHeaders });
    const redir = (r.text.match(/<redirect url="([^"]+)"/) || [])[1];
    if (redir) await req(new URL(decode(redir), action).href, jar);
    check = await req(`${TRADE}/sobs/view/bid/search.xhtml`, jar);
    if (!isLogin(check)) return jar;
  }
  const msg = decode((r.text.match(/class="[^"]*ui-messages?-error[^"]*"[^>]*>([\s\S]{0,400}?)<\/(div|span|ul)>/) || [])[1]).slice(0, 120);
  throw new Error(`trade: вход не удался${msg ? ` (${msg})` : ''} — проверьте TRADE_LOGIN и TRADE_PASSWORD`);
}

// "11.12.2026 12:55" (Бишкек) -> ISO
function ruDate(s) {
  const m = s && s.match(/(\d\d)\.(\d\d)\.(\d{4})(?:\s+(\d\d):(\d\d))?/);
  return m ? new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4] || '00'}:${m[5] || '00'}:00+06:00`).toISOString() : null;
}
const num = (s) => { const v = parseFloat(String(s ?? '').replace(/[\s ]/g, '').replace(',', '.')); return isNaN(v) ? null : v; };

// Список: search.xhtml, таблица PrimeFaces с ленивой пагинацией. Колонки ищем по заголовкам.
export async function collectTrade(jar, maxDays = 60) {
  const now = Date.now();
  const page = await req(`${TRADE}/sobs/view/bid/search.xhtml`, jar);
  if (isLogin(page)) throw new Error('trade: сессия не вошла');
  const h = page.text;
  const tid = (h.match(/id="([\w:]+:table)"/) || [])[1];
  if (!tid) throw new Error('trade: не нашёл таблицу тендеров');
  const pos = h.indexOf(`id="${tid}"`);
  const forms = [...h.matchAll(/<form id="([^"]+)"[^>]*action="([^"]+)"/g)].filter((m) => m.index < pos);
  const fm = forms[forms.length - 1];
  const formId = fm ? fm[1] : tid.split(':')[0];
  const action = new URL(decode(fm ? fm[2] : page.url), page.url).href;
  const vs = (h.match(/name="javax\.faces\.ViewState"[^>]*value="([^"]+)"/) || h.match(/value="([^"]+)"[^>]*name="javax\.faces\.ViewState"/) || [])[1];
  const head = [...h.slice(pos).matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)].slice(0, 20).map((m) => decode(m[1]));
  const ix = (re, d) => { const i = head.findIndex((x) => re.test(x)); return i >= 0 ? i : d; };
  const col = { number: ix(/Номер/, 0), org: ix(/организац/i, 1), title: ix(/Наименование/, 2), kind: ix(/^Вид/, 3), method: ix(/Метод|Способ/, 4),
    amount: ix(/сумма/i, 6), pub: ix(/опублик/i, 7), deadline: ix(/Срок/, 8) };
  const stopAt = now - maxDays * 864e5;
  const out = [], seen = new Set();
  let pages = 0;
  for (let first = 0; first < 40000; first += 500) {
    const body = new URLSearchParams({
      [formId]: formId, 'javax.faces.ViewState': vs, 'javax.faces.partial.ajax': 'true', 'javax.faces.source': tid,
      'javax.faces.partial.execute': tid, 'javax.faces.partial.render': tid,
      [`${tid}_pagination`]: 'true', [`${tid}_first`]: String(first), [`${tid}_rows`]: '500', [`${tid}_encodeFeature`]: 'true',
    });
    const x = (await req(action, jar, { method: 'POST', body, headers: ajaxHeaders })).text;
    const rows = x.split(/<tr data-ri=/).slice(1);
    pages++;
    if (!rows.length) break;
    let added = 0, lastPub = null, firstPub = null;
    for (const r of rows) {
      const cells = [...r.matchAll(/<td role="gridcell"[^>]*>([\s\S]*?)<\/td>/g)].map((m) => decode(m[1].replace(/^\s*<span class="ui-column-title">[\s\S]*?<\/span>/, '').replace(/^\s*<span>[^<]*<\/span>/, '')));
      const id = (r.match(/[?&]id=(\d+)/) || r.match(/data-rk="(\d+)"/) || [])[1];
      if (!id || seen.has(id)) continue;
      seen.add(id); added++;
      const t = {
        source: 'gov', ext_id: id, number: cells[col.number] || null, org: cells[col.org] || null, kind: cells[col.kind] || null,
        title: cells[col.title] || null, method: cells[col.method] || null, amount: num(cells[col.amount]),
        published_at: ruDate(cells[col.pub]), deadline: ruDate(cells[col.deadline]), category: null, region: null,
        url: `${TRADE}/sobs/view/bid/short_info.xhtml?id=${id}`,
      };
      lastPub = t.published_at || lastPub; firstPub = firstPub || t.published_at;
      if (t.deadline && Date.parse(t.deadline) > now) out.push(t);
    }
    if (!added || rows.length < 500) break;
    // Останавливаемся по дате, только если список идёт от новых к старым.
    if (firstPub && lastPub && firstPub >= lastPub && Date.parse(lastPub) < stopAt) break;
  }
  if (!seen.size) throw new Error(`trade: список пустой (колонки: ${head.join(' | ').slice(0, 200)})`);
  console.log(`trade: строк ${seen.size}, страниц ${pages}, колонки: ${head.join(' | ').slice(0, 200)}`);
  return out;
}
