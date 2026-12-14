// Ежедневная выгрузка для проверки Claude: все открытые тендеры на товары с лотами, позициями и текстами ТЗ.
// Сверку с прайсами делает Claude сам, независимо от сайта, поэтому здесь ничего не отбрасываем по прайсам.
// Запуск после collect.mjs (нужен tenders.json): node collector/daily.mjs <папка>
//   <папка>/open.json     — все открытые тендеры со всех порталов (список, как у collect.mjs)
//   <папка>/details.json  — подробности по товарным тендерам от MIN_AMOUNT (кэш: уже скачанные не качаем заново)
//   <папка>/site.json     — что нашёл сайт (/api/matches), если заданы SITE_URL и INGEST_TOKEN: для сравнения
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { jsfDetails, gzDetails, attachTz, detectRegion } from './details.mjs';

const DIR = process.argv[2] || 'daily';
const MIN_AMOUNT = Number(process.env.MIN_AMOUNT) || 250000;
const DEADLINE = Date.now() + (Number(process.env.DAILY_MINUTES) || 35) * 60e3;
mkdirSync(DIR, { recursive: true });

const open = JSON.parse(readFileSync('tenders.json', 'utf8'));
writeFileSync(`${DIR}/open.json`, JSON.stringify(open));

const key = (t) => `${t.source}:${t.ext_id}`;
const old = existsSync(`${DIR}/details.json`) ? JSON.parse(readFileSync(`${DIR}/details.json`, 'utf8')) : {};
const goods = open.filter((t) => t.source !== 'tenders.kg' && /товар/i.test(t.kind || '') && (t.amount == null || t.amount >= MIN_AMOUNT));
const out = {};
for (const t of goods) if (old[key(t)]) out[key(t)] = old[key(t)];
// Сначала свежие: если не успеем всё, недокачанное возьмём завтра.
const queue = goods.filter((t) => !out[key(t)]).sort((a, b) => String(b.published_at).localeCompare(String(a.published_at)));
console.log(`открытых ${open.length}, товарных от ${MIN_AMOUNT}: ${goods.length}, из кэша ${goods.length - queue.length}, качаем ${queue.length}`);

let ok = 0, fail = 0;
const retry = [];
const fetchOne = async (t) => {
  const d = t.source === 'goszakupki' ? await gzDetails(t.ext_id) : await jsfDetails(t.source === 'gov' ? 'zakupki.gov.kg' : 'zakupki.okmot.kg', t.ext_id);
  await attachTz(d);
  if (!d.region) d.region = detectRegion(t.org, t.title);
  out[key(t)] = d;
  ok++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const worker = async () => {
  while (queue.length && Date.now() < DEADLINE) {
    const t = queue.shift();
    try { await fetchOne(t); } catch { retry.push(t); }
  }
};
await Promise.all(Array.from({ length: 6 }, worker));
// zakupki.gov.kg при 6 потоках часто отвечает 500: повторяем отказы медленно, по 2 потока с паузой.
for (let round = 1; round <= 3 && retry.length && Date.now() < DEADLINE; round++) {
  const again = retry.splice(0);
  console.log(`повтор ${round}: ${again.length}`);
  await Promise.all(Array.from({ length: 2 }, async () => {
    while (again.length && Date.now() < DEADLINE) {
      const t = again.shift();
      try { await fetchOne(t); } catch (e) { retry.push(t); if (round === 3 && fail++ < 5) console.log('ошибка', key(t), String(e.message || e).slice(0, 120)); }
      await sleep(1500);
    }
    retry.push(...again.splice(0));
  }));
}
fail = retry.length;
writeFileSync(`${DIR}/details.json`, JSON.stringify(out));
console.log(`подробности: новых ${ok}, ошибок ${fail}, не успели ${queue.length}`);

const SITE = (process.env.SITE_URL || '').replace(/\/$/, '');
if (SITE && process.env.INGEST_TOKEN) {
  try {
    const r = await fetch(`${SITE}/api/matches?min_profit=0&limit=300`, { headers: { Authorization: `Bearer ${process.env.INGEST_TOKEN}` }, signal: AbortSignal.timeout(90000) });
    writeFileSync(`${DIR}/site.json`, await r.text());
    console.log('сайт:', r.status);
  } catch (e) { console.log('сайт: ошибка', String(e.message || e)); }
}
writeFileSync(`${DIR}/README.txt`, `Выгрузка ${new Date().toISOString()}: открытых ${open.length}, подробностей ${Object.keys(out).length}, не успели ${queue.length}\n`);
