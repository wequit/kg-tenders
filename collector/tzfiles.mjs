// Файлы ТЗ: скачать docx/xlsx и вытащить текст без сторонних библиотек (ZIP + zlib из Node).
import { inflateRawSync } from 'node:zlib';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36';
const MAX_BYTES = 6 * 1024 * 1024;

// Служебные файлы, где ТЗ точно нет: реквизиты, инструкции, договоры, законы.
const SKIP = /реквиз|rekviz|банк|bank|депозит|счет|сч[её]т|schet|инструкц|instrukts|instruc|договор|dogovor|контракт|kontrakt|закон|zakon|приказ|prikaz|письмо|pismo|положени|устав|протокол|декларац|шаблон/i;
export const tzWanted = (name) => /\.(docx|xlsx)$/i.test(name || '') && !SKIP.test(name || '');

// Записи ZIP по центральному каталогу.
function unzip(buf, want) {
  const out = {};
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return out;
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let k = 0; k < n && p + 46 <= buf.length; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    p += 46 + nl + el + cl;
    if (!want(name)) continue;
    const ln = buf.readUInt16LE(off + 26), le = buf.readUInt16LE(off + 28);
    const data = buf.subarray(off + 30 + ln + le, off + 30 + ln + le + csize);
    try { out[name] = (method === 8 ? inflateRawSync(data) : data).toString('utf8'); } catch { /* битая запись */ }
  }
  return out;
}

const ent = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');
const tidy = (s) => s.replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();

function docxText(buf) {
  const z = unzip(buf, (n) => n === 'word/document.xml');
  const x = z['word/document.xml'];
  if (!x) return '';
  return tidy(ent(x
    .replace(/<w:tab\/>/g, ' ').replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<\/w:tc>/g, ' | ').replace(/<\/w:tr>/g, '\n').replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')).replace(/ \| \n/g, '\n').replace(/\n \| /g, '\n'));
}

function xlsxText(buf) {
  const z = unzip(buf, (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const shared = [...(z['xl/sharedStrings.xml'] || '').matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map((m) => ent([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')));
  const lines = [];
  for (const [name, x] of Object.entries(z)) {
    if (!name.startsWith('xl/worksheets/')) continue;
    for (const row of xlsxRows(x)) {
      if (lines.length >= 5000) break;
      const cells = [...row.matchAll(/<c([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map((c) => {
        const attrs = c[1], body = c[2] || '';
        const v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        if (/t="s"/.test(attrs) && v != null) return shared[+v] || '';
        if (/t="inlineStr"/.test(attrs)) return ent((body.match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1] || '');
        return v != null ? ent(v) : '';
      }).filter((v) => v !== '');
      if (cells.length) lines.push(cells.join(' | '));
    }
  }
  return tidy(lines.join('\n'));
}

// Строки листа без регулярки «<row…>…</row>»: на листах с тысячами пустых <row …/> она работала квадратично
// и вешала весь сбор (14.12: шаг «Подробности» стоял 17 минут на одном xlsx).
function* xlsxRows(x) {
  let i = 0;
  for (;;) {
    const a = x.indexOf('<row', i);
    if (a < 0) return;
    const gt = x.indexOf('>', a);
    if (gt < 0) return;
    const ch = x[a + 4];
    if (ch !== ' ' && ch !== '>' && ch !== '/') { i = a + 4; continue; } // <rowBreaks> и т.п.
    if (x[gt - 1] === '/') { i = gt + 1; continue; } // пустая строка <row …/>
    const b = x.indexOf('</row>', gt);
    if (b < 0) return;
    yield x.slice(a, b + 6);
    i = b + 6;
  }
}

// Скачать файл и вернуть его текст (обрезанный), либо null.
export async function fetchTz(url, name, { cookie, limit = 12000 } = {}) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, ...(cookie ? { Cookie: cookie } : {}) }, signal: AbortSignal.timeout(45000) });
    if (!res.ok) return null;
    const len = Number(res.headers.get('content-length') || 0);
    if (len > MAX_BYTES) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_BYTES || buf.readUInt32LE(0) !== 0x04034b50) return null;   // не ZIP — значит не docx/xlsx
    const text = /\.xlsx$/i.test(name) ? xlsxText(buf) : docxText(buf);
    return text ? text.slice(0, limit) : null;
  } catch { return null; }
}

export { docxText, xlsxText, unzip, ent as xmlEnt };
