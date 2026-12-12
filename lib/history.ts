import { sql } from './db';
import { norm, stemWord } from './fmt';

// История итогов: кто и со какой скидкой от лимита выигрывал у этого заказчика и в похожих лотах.
export type Deal = { lot_name: string; winner: string; org: string | null; limit: number; contract: number; disc: number; signed: string | null; source: string };
export type Stats = { n: number; median: number; p25: number; p75: number; winners: { name: string; n: number }[] };
export type LotHint = { lot: number; name: string; terms: string[]; deals: Deal[]; stats: Stats | null; bid: number | null };
export type History = { org: { deals: Deal[]; stats: Stats | null; total: number } | null; lots: LotHint[]; size: number };

const STOP = new Set(['приобретен', 'приобрет', 'закупк', 'закуп', 'товар', 'поставк', 'постав', 'нужд', 'для', 'лот', 'услуг', 'работ', 'материал',
  'предмет', 'издел', 'прочих', 'прочи', 'разн', 'всех', 'нужн', 'года', 'год', 'кабинет', 'школ', 'учрежден', 'отдел', 'управлен', 'район', 'аймак', 'айыл',
  'алуу', 'сатып', 'принадлежност', 'техник', 'издели', 'расходн', 'комплект', 'инвентар', 'хозяйствен', 'шрифт', 'үчүн', 'жана', 'приобретение', 'закупка', 'покупк', 'обеспечен', 'оборудован']);

function terms(text: string): string[] {
  const words = norm(text).replace(/[^a-zа-я0-9ңөү\s-]/g, ' ').split(/[\s-]+/).filter((w) => w.length >= 3);
  const out: string[] = [];
  for (const w of words) {
    const s = stemWord(w);
    if (s.length < 3 || STOP.has(s) || STOP.has(w) || /^\d+$/.test(s)) continue;
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

const q = (a: number[], p: number) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
};
function stats(deals: Deal[]): Stats | null {
  if (!deals.length) return null;
  const d = deals.map((x) => x.disc);
  const w = new Map<string, number>();
  for (const x of deals) w.set(x.winner, (w.get(x.winner) || 0) + 1);
  return {
    n: deals.length, median: q(d, 0.5), p25: q(d, 0.25), p75: q(d, 0.75),
    winners: [...w].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, n]) => ({ name, n })),
  };
}

const COLS = `lot_name, winner, org, source, limit_amt::float8 as "limit", contract::float8 as contract, signed::text as signed,
  1 - contract / limit_amt as disc`;
const OK = `limit_amt > 0 and contract > 0 and contract <= limit_amt * 1.02 and contract >= limit_amt * 0.1`;
const toDeal = (r: Record<string, unknown>): Deal => ({
  lot_name: String(r.lot_name || ''), winner: String(r.winner || ''), org: (r.org as string) || null, source: String(r.source),
  limit: Number(r.limit), contract: Number(r.contract), disc: Math.max(0, Number(r.disc)), signed: (r.signed as string) || null,
});

type LotIn = { name?: string; amount?: number | null; items?: { spec?: string | null; okgz?: string | null }[] };

export async function tenderHistory(t: { source: string; number: string | null; org: string | null }, lots: LotIn[]): Promise<History> {
  const [{ n: size } = { n: 0 }] = await sql.query('select (exists (select 1 from results))::int as n');
  if (!size) return { org: null, lots: [], size: 0 };

  const orgP = (async (): Promise<History['org']> => {
  if (!t.org) return null;
    const rows = await sql.query(`select ${COLS} from results where org = $1 and ${OK} and number <> $2 order by signed desc nulls last limit 60`, [t.org, t.number || '']);
    const [{ n }] = await sql.query('select count(*)::int as n from results where org = $1', [t.org]);
    const deals = rows.map(toDeal);
    return { deals, stats: stats(deals), total: n };
  })();

  const out = await Promise.all(lots.slice(0, 8).map(async (l, i): Promise<LotHint> => {
    const item = l.items?.[0];
    // Сначала слова из названия лота, потом из названия ОКГЗ; однокоренные («принтер» и «принтерн») — один раз, по короткому.
    const ts: string[] = [];
    for (const w of [...terms(l.name || ''), ...terms(item?.okgz?.split(' : ')[1] || '')]) {
      const j = ts.findIndex((x) => x.startsWith(w) || w.startsWith(x));
      if (j < 0) ts.push(w); else if (w.length < ts[j].length) ts[j] = w;
    }
    ts.splice(3);
    let deals: Deal[] = [];
    let used: string[] = [];
    // Сначала все значимые слова, потом меньше — пока не наберётся хотя бы 3 договора.
    for (let k = ts.length; k >= 1 && deals.length < 3; k--) {
      const use = ts.slice(0, k);
      if (k === 1 && use[0].length < 5) break;
      // Слово ищем с начала слова (не «...ноутбук» внутри другого слова).
      const where = use.map((_, j) => `lower(replace(lot_name, 'ё', 'е')) ~ $${j + 2}`).join(' and ');
      const rows = await sql.query(`select ${COLS} from results where ${OK} and number <> $1 and ${where} and lower(lot_name) !~ '(услуг|ремонт|обслужив|интернет|связи|тест)' order by signed desc nulls last limit 80`,
        [t.number || '', ...use.map((w) => `(^|[^а-яa-z0-9])${w.replace(/[^а-яa-z0-9ңөү]/g, '')}`)]);
      deals = rows.map(toDeal);
      // Сравнимые по размеру (лимит от 1/5 до 5 раз от нашего лота) точнее говорят о скидке, чем мелкие закупки.
      if (l.amount) {
        const near = deals.filter((d) => d.limit >= l.amount! / 5 && d.limit <= l.amount! * 5);
        if (near.length >= 5) deals = near;
      }
      used = use;
    }
    const st = deals.length >= 3 ? stats(deals) : null;
    return { lot: i, name: l.name || '', terms: used, deals, stats: st, bid: st && l.amount ? Math.round(l.amount * (1 - st.median)) : null };
  }));
  return { org: await orgP, lots: out, size };
}
