import { unzip, xmlEnt } from './tzfiles.mjs';
const UA = 'Mozilla/5.0 (compatible; TaptymPriceBot/1.0; +https://taptymm.vercel.app)';
const home = await (await fetch('https://spectr.kg/', { headers: { 'user-agent': UA } })).text();
const url = home.match(/https:\/\/spectr\.kg\/wp-content\/uploads\/[^"']+\.xlsx/)[0];
const buf = Buffer.from(await (await fetch(url, { headers: { 'user-agent': UA } })).arrayBuffer());
console.log(url, buf.length);
const z = unzip(buf, (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n) || n === 'xl/workbook.xml');
console.log(Object.keys(z), (z['xl/workbook.xml'] || '').match(/<sheet [^>]+>/g));
const shared = [...(z['xl/sharedStrings.xml'] || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => xmlEnt([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')));
for (const [name, x] of Object.entries(z)) {
  if (!name.includes('worksheets')) continue;
  const rows = x.split('<row').slice(1);
  console.log(`\n### ${name} rows=${rows.length}`);
  for (const r of [...rows.slice(0, 25), ...rows.slice(200, 205), ...rows.slice(-3)]) {
    const cells = [...r.matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map((c) => {
      const v = (c[3] || '').match(/<v>([\s\S]*?)<\/v>/)?.[1];
      return `${c[1]}=${/t="s"/.test(c[2]) && v != null ? shared[+v] : v ?? ''}`; }).filter((s) => !/=$/.test(s));
    console.log(cells.join(' | ').slice(0, 300));
  }
}
