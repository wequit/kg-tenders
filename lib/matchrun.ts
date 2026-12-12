// Сверка с базой: каталог, настройки, пересчёт всех открытых тендеров, уведомления в Telegram.
import { memo, clearMemo } from './memo';
import { sql, ensureSchema } from './db';
import { tgSend } from './users';
import { fmtMoney, fmtDate } from './fmt';
import { buildIndex, computeTender, summarize, DEFAULT_SETTINGS, type CatItem, type Index, type Settings, type TDetails } from './match';

export async function getSettings(): Promise<Settings> {
  await ensureSchema();
  const [row] = await sql.query("select v from settings where k = 'match'");
  const v = (row?.v || {}) as Partial<Settings>;
  return { ...DEFAULT_SETTINGS, ...v, rates: { ...DEFAULT_SETTINGS.rates, ...(v.rates || {}) } };
}
export async function saveSettings(v: Settings) {
  await sql.query("insert into settings (k, v) values ('match', $1) on conflict (k) do update set v = $1", [JSON.stringify(v)]);
}

// Каталог с индексом держим в памяти 5 минут: страница тендера открывается без повторной загрузки 5 тыс. позиций.
export function loadIndex(s?: Settings): Promise<Index> { return s ? loadIndexNow(s) : memo('idx', 300e3, () => loadIndexNow()); }
async function loadIndexNow(s?: Settings): Promise<Index> {
  await ensureSchema();
  const settings = s || (await getSettings());
  const rows = await sql.query(
    'select key, supplier, city, lead_days, category, name, code, brand, price::float8 as price, currency, stock, warranty from catalog');
  return buildIndex(rows as CatItem[], settings);
}

export async function picksFor(ids: string[]) {
  const out: Record<string, Record<string, string>> = {};
  if (!ids.length) return out;
  const rows = await sql.query('select tender_id, lot, item, catalog_key from picks where tender_id = any($1)', [ids]);
  for (const r of rows) (out[r.tender_id] ??= {})[`${r.lot}:${r.item}`] = r.catalog_key;
  return out;
}

// Пересчитать все открытые тендеры с подробностями (или только указанные).
export async function recompute(opts: { ids?: string[]; origin?: string } = {}) {
  const t0 = Date.now();
  clearMemo();   // прайсы, настройки или подробности поменялись — кеши списков и каталога устарели
  const idx = await loadIndex();
  if (!idx.items.length) return { tenders: 0, catalog: 0, notified: 0, ms: Date.now() - t0 };
  let done = 0, lastId = '';
  for (;;) {
    const rows = opts.ids
      ? (lastId ? [] : await sql.query(`select id, deadline, details from tenders where id = any($1) and details is not null`, [opts.ids]))
      : await sql.query(
        `select id, deadline, details from tenders where details is not null and deadline > now() and id > $1 order by id limit 300`, [lastId]);
    if (!rows.length) break;
    lastId = rows[rows.length - 1].id;
    const picks = await picksFor(rows.map((r) => r.id));
    const out = rows.map((r) => {
      const res = computeTender(idx, r.details as TDetails, r.deadline, picks[r.id]);
      return {
        tender_id: r.id, cost: res.cost, profit: res.profit, profit_est: res.profit_est, profit_part: res.profit_part, items_total: res.items_total,
        items_exact: res.items_exact, items_possible: res.items_possible, flags: res.flags, summary: summarize(res),
      };
    });
    await sql.query(
      `insert into matches (tender_id, cost, profit, profit_est, profit_part, items_total, items_exact, items_possible, flags, summary, computed_at)
       select tender_id, cost, profit, profit_est, profit_part, items_total, items_exact, items_possible, flags, summary, now()
       from jsonb_to_recordset($1::jsonb) as x(tender_id text, cost numeric, profit numeric, profit_est numeric, profit_part numeric, items_total int,
         items_exact int, items_possible int, flags jsonb, summary jsonb)
       on conflict (tender_id) do update set cost = excluded.cost, profit = excluded.profit, profit_est = excluded.profit_est, profit_part = excluded.profit_part,
         items_total = excluded.items_total, items_exact = excluded.items_exact, items_possible = excluded.items_possible,
         flags = excluded.flags, summary = excluded.summary, computed_at = now()`,
      [JSON.stringify(out)]);
    done += rows.length;
    if (opts.ids) break;
  }
  const notified = opts.ids ? 0 : await notify(idx.s, opts.origin);
  return { tenders: done, catalog: idx.items.length, notified, ms: Date.now() - t0 };
}

// Telegram: новые тендеры с прибылью от порога — одним сообщением всей команде.
// При первом запуске просто помечаем всё как отправленное, чтобы не засыпать чат старыми тендерами.
export async function notify(s: Settings, origin?: string) {
  const [{ n }] = await sql.query('select count(*)::int as n from matches where notified_at is not null');
  const cond = `m.notified_at is null and t.deadline > now() and greatest(m.profit, m.profit_est, m.profit_part) >= $1`;
  if (!n || !s.notify) {
    await sql.query(`update matches m set notified_at = now() from tenders t where t.id = m.tender_id and ${cond}`, [s.minProfit]);
    return 0;
  }
  // У каждого свой порог (страница «Моё»), поэтому берём тендеры от самого низкого порога.
  const users = await sql.query(
    `select u.tg_id::text as id, coalesce(p.min_profit::float8, $1) as min from users u left join user_prefs p on p.tg_id = u.tg_id
     where u.role in ('admin', 'member') and u.tg_id > 0 and coalesce(p.notify, true)`, [s.minProfit]);
  const low = Math.min(s.minProfit, ...users.map((u) => u.min));
  const rows = await sql.query(
    `select t.id, t.title, t.org, t.deadline, t.amount::float8 as amount, m.profit::float8 as profit, m.profit_est::float8 as profit_est,
            coalesce(m.profit_part, 0)::float8 as profit_part, m.items_total, m.items_exact, m.flags, m.summary
     from matches m join tenders t on t.id = m.tender_id left join marks k on k.tender_id = t.id
     where ${cond} and coalesce(k.status, 'new') <> 'reject'
     order by greatest(m.profit, m.profit_est, m.profit_part) desc limit 30`, [low]);
  if (!rows.length) return 0;
  const site = (origin || process.env.SITE_URL || 'https://taptymm.vercel.app').replace(/\/$/, '');
  const line = (r: Record<string, any>) => {
    const f = r.flags || {};
    const warn = [f.gopp_urgent && 'ГОПП деньгами, мало дней', f.gopp === 'money' && !f.gopp_urgent && (f.gopp_today ? 'ГОПП деньгами: перевести сегодня' : 'ГОПП деньгами'), f.sample && 'образец', f.experience && (f.exp_ok ? '' : f.exp_need ? `опыт ${fmtMoney(f.exp_need)}, не хватает` : 'опыт')]
      .filter(Boolean).join(', ');
    const covered = (r.summary || []).reduce((a: number, l: { covered?: number }) => a + (l.covered || 0), 0);
    const p = r.profit > 0 ? `прибыль ${fmtMoney(r.profit)} сом`
      : r.profit_est > 0 ? `прибыль ≈${fmtMoney(r.profit_est)} сом (по похожим, проверить)`
      : `частично: закрыто ${covered} из ${r.items_total}, прибыль ≈${fmtMoney(r.profit_part)} сом по закрытой части, остальное докупить`;
    return `• ${r.title?.slice(0, 90)}\n  ${r.org?.slice(0, 60)}\n  ${fmtMoney(r.amount)} сом, ${p}, совпало ${r.items_exact}/${r.items_total}\n`
      + `  подача до ${fmtDate(r.deadline)}${warn ? ` · ⚠ ${warn}` : ''}\n  ${site}/t/${encodeURIComponent(r.id)}`;
  };
  let sent = 0;
  for (const u of users) {
    const mine = rows.filter((r) => Math.max(r.profit, r.profit_est, r.profit_part) >= u.min).slice(0, 12);
    if (!mine.length) continue;
    await tgSend(u.id, `Новые тендеры по прайсам (прибыль от ${fmtMoney(u.min)} сом):\n\n${mine.map(line).join('\n\n')}`.slice(0, 4000));
    sent++;
  }
  await sql.query('update matches set notified_at = now() where tender_id = any($1)', [rows.map((r) => r.id)]);
  return sent ? rows.length : 0;
}
