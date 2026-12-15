// Сверка с базой: каталог, настройки, пересчёт всех открытых тендеров, уведомления в Telegram.
import { memo, clearMemo } from './memo';
import { sql, ensureSchema } from './db';
import { tgSend } from './users';
import { fmtMoney, fmtDate } from './fmt';
import { buildIndex, computeTender, summarize, DEFAULT_SETTINGS, type CatItem, type Index, type Settings, type TDetails } from './match';
import { clean } from './costs';
import { CAT, RETAIL_OWNER } from './shared';

// Прайсы, настройки, ручной выбор и сверка — у каждого пользователя свои (owner = его id).
export async function getSettings(owner: string): Promise<Settings> {
  await ensureSchema();
  const [row] = await sql.query('select v from settings where k = $1', [`match:${owner}`]);
  // Юрлица с опытом — личные: у нового пользователя их нет, пока сам не впишет.
  const v = (row?.v || { companies: [] }) as Partial<Settings>;
  return { ...DEFAULT_SETTINGS, ...v, rates: { '*': v.rates?.['*'] && v.rates['*'] !== 87.5 ? v.rates['*'] : 90 }, costs: clean(v.costs) };
}
export async function saveSettings(owner: string, v: Settings) {
  await sql.query('insert into settings (k, v) values ($1, $2) on conflict (k) do update set v = $2', [`match:${owner}`, JSON.stringify(v)]);
}
// У кого загружены прайсы — для них сборщик пересчитывает сверку.
export async function priceOwners(): Promise<string[]> {
  await ensureSchema();
  // Если есть общий прайс или розничные цены магазинов — сверка нужна каждому участнику команды, даже без своих прайсов.
  return (await sql.query(
    `select distinct owner::text as o from pprice_files
     union select u.tg_id::text from users u where u.role in ('admin', 'member')
       and (exists (select 1 from shared_prices) or exists (select 1 from pcatalog where owner = ${RETAIL_OWNER}))`)).map((r) => r.o as string);
}
// Для запросов по ключу (Claude, выгрузки) без указания владельца — первый админ.
export async function defaultOwner(): Promise<string> {
  const [u] = await sql.query("select tg_id::text as id from users where role = 'admin' and tg_id > 0 order by created_at limit 1");
  return u?.id || '0';
}

// Каталог с индексом держим в памяти 5 минут: страница тендера открывается без повторной загрузки 5 тыс. позиций.
export function loadIndex(owner: string, s?: Settings): Promise<Index> { return s ? loadIndexNow(owner, s) : memo(`idx:${owner}`, 300e3, () => loadIndexNow(owner)); }
async function loadIndexNow(owner: string, s?: Settings): Promise<Index> {
  await ensureSchema();
  const settings = s || (await getSettings(owner));
  const rows = await sql.query(
    `select key, supplier, city, lead_days, category, name, code, brand, price::float8 as price, currency, stock, warranty, url from ${CAT} c`, [owner]);
  return buildIndex(rows as CatItem[], settings);
}

export async function picksFor(owner: string, ids: string[]) {
  const out: Record<string, Record<string, string>> = {};
  if (!ids.length) return out;
  const rows = await sql.query('select tender_id, lot, item, catalog_key from ppicks where owner = $1 and tender_id = any($2)', [owner, ids]);
  for (const r of rows) (out[r.tender_id] ??= {})[`${r.lot}:${r.item}`] = r.catalog_key;
  return out;
}

// Сброс кешей пользователя (и общих списков, где видна его сверка).
export const clearOwner = (owner: string) => { clearMemo(`idx:${owner}`); clearMemo(`fit:${owner}`); clearMemo(`tenders:${owner}`); };

// Пересчитать сверку пользователя.
//   full — все открытые тендеры (после смены прайсов или настроек);
//   иначе только новые, с обновлёнными подробностями или сверенные не сегодня (раз в день всё обновляется: дни до подачи, ГОПП).
export async function recompute(owner: string, opts: { ids?: string[]; origin?: string; full?: boolean } = {}) {
  const t0 = Date.now();
  clearOwner(owner);
  const idx = await loadIndex(owner);
  if (!idx.items.length) return { owner, tenders: 0, catalog: 0, notified: 0, ms: Date.now() - t0 };
  let done = 0, lastId = '';
  // Начало сегодняшнего дня по Бишкеку (UTC+6).
  const today = new Date(Math.floor((Date.now() + 6 * 3600e3) / 864e5) * 864e5 - 6 * 3600e3).toISOString();
  for (;;) {
    const rows = opts.ids
      ? (lastId ? [] : await sql.query(`select id, deadline, details from tenders where id = any($1) and details is not null`, [opts.ids]))
      : await sql.query(
        `select t.id, t.deadline, t.details from tenders t left join pmatches m on m.owner = $2 and m.tender_id = t.id
         where t.details is not null and t.deadline > now() and t.id > $1
           ${opts.full ? '' : 'and (m.tender_id is null or m.computed_at < $3 or t.details_at > m.computed_at)'}
         order by t.id limit 300`, opts.full ? [lastId, owner] : [lastId, owner, today]);
    if (!rows.length) break;
    lastId = rows[rows.length - 1].id;
    const picks = await picksFor(owner, rows.map((r) => r.id));
    const out = rows.map((r) => {
      const res = computeTender(idx, r.details as TDetails, r.deadline, picks[r.id]);
      return {
        tender_id: r.id, cost: res.cost, profit: res.profit, profit_est: res.profit_est, profit_part: res.profit_part, items_total: res.items_total,
        items_exact: res.items_exact, items_possible: res.items_possible, flags: res.flags, summary: summarize(res),
      };
    });
    await sql.query(
      `insert into pmatches (owner, tender_id, cost, profit, profit_est, profit_part, items_total, items_exact, items_possible, flags, summary, computed_at)
       select $2::bigint, tender_id, cost, profit, profit_est, profit_part, items_total, items_exact, items_possible, flags, summary, now()
       from jsonb_to_recordset($1::jsonb) as x(tender_id text, cost numeric, profit numeric, profit_est numeric, profit_part numeric, items_total int,
         items_exact int, items_possible int, flags jsonb, summary jsonb)
       on conflict (owner, tender_id) do update set cost = excluded.cost, profit = excluded.profit, profit_est = excluded.profit_est, profit_part = excluded.profit_part,
         items_total = excluded.items_total, items_exact = excluded.items_exact, items_possible = excluded.items_possible,
         flags = excluded.flags, summary = excluded.summary, computed_at = now()`,
      [JSON.stringify(out), owner]);
    done += rows.length;
    if (opts.ids) break;
  }
  const notified = opts.ids ? 0 : await notify(owner, idx.s, opts.origin);
  return { owner, tenders: done, catalog: idx.items.length, notified, ms: Date.now() - t0 };
}

// Telegram: новые тендеры по своим прайсам с прибылью от своего порога — владельцу прайсов.
// При первом запуске просто помечаем всё как отправленное, чтобы не засыпать чат старыми тендерами.
export async function notify(owner: string, s: Settings, origin?: string) {
  const [{ n }] = await sql.query('select count(*)::int as n from pmatches where owner = $1 and notified_at is not null', [owner]);
  const cond = `m.owner = $2 and m.notified_at is null and t.deadline > now() and greatest(m.profit, m.profit_est, m.profit_part) >= $1`;
  if (!n) {
    await sql.query(`update pmatches m set notified_at = now() from tenders t where t.id = m.tender_id and ${cond}`, [s.minProfit, owner]);
    return 0;
  }
  // Только самому владельцу прайсов, если он вошёл через Telegram и не выключил уведомления («Настройки → Telegram»).
  const users = await sql.query(
    `select u.tg_id::text as id, coalesce(p.min_profit::float8, $1) as min from users u left join user_prefs p on p.tg_id = u.tg_id
     where u.tg_id = $2 and u.tg_id > 0 and u.role in ('admin', 'member') and coalesce(p.notify, true)`, [s.minProfit, owner]);
  const low = Math.min(s.minProfit, ...users.map((u) => u.min));
  const rows = await sql.query(
    `select t.id, t.title, t.org, t.deadline, t.amount::float8 as amount, m.profit::float8 as profit, m.profit_est::float8 as profit_est,
            coalesce(m.profit_part, 0)::float8 as profit_part, m.items_total, m.items_exact, m.flags, m.summary
     from pmatches m join tenders t on t.id = m.tender_id left join marks k on k.tender_id = t.id
     where ${cond} and coalesce(k.status, 'new') <> 'reject'
     order by greatest(m.profit, m.profit_est, m.profit_part) desc limit 30`, [low, owner]);
  if (!rows.length) return 0;
  const site = (origin || process.env.SITE_URL || 'https://taptymm.vercel.app').replace(/\/$/, '');
  const line = (r: Record<string, any>) => {
    const f = r.flags || {};
    const warn = [f.gopp_urgent && 'ГОПП деньгами, мало дней', f.gopp === 'money' && !f.gopp_urgent && (f.gopp_today ? 'ГОПП деньгами: перевести сегодня' : 'ГОПП деньгами'), f.sample && 'образец']
      .filter(Boolean).join(', ');
    const covered = (r.summary || []).reduce((a: number, l: { covered?: number }) => a + (l.covered || 0), 0);
    const p = r.profit > 0 ? `прибыль ${fmtMoney(r.profit)} сом`
      : r.profit_est > 0 ? `прибыль ≈${fmtMoney(r.profit_est)} сом (по похожим, проверить)`
      : `частично: закрыто ${covered} из ${r.items_total}, прибыль ≈${fmtMoney(r.profit_part)} сом по закрытой части, остальное докупить`;
    const good = (r.summary || []).filter((l: { profit: number; profit_est: number }) => l.profit > 0 || l.profit_est > 0);
    const retail = good.length > 0 && good.every((l: { retail?: boolean }) => l.retail) ? ' (по розничным ценам магазинов — оптовую уточнить)' : '';
    return `• ${r.title?.slice(0, 90)}\n  ${r.org?.slice(0, 60)}\n  ${fmtMoney(r.amount)} сом, ${p}${retail}, совпало ${r.items_exact}/${r.items_total}\n`
      + `  подача до ${fmtDate(r.deadline)}${warn ? ` · ⚠ ${warn}` : ''}\n  ${site}/t/${encodeURIComponent(r.id)}`;
  };
  let sent = 0;
  for (const u of users) {
    const mine = rows.filter((r) => Math.max(r.profit, r.profit_est, r.profit_part) >= u.min).slice(0, 12);
    if (!mine.length) continue;
    await tgSend(u.id, `Новые тендеры по прайсам (прибыль от ${fmtMoney(u.min)} сом):\n\n${mine.map(line).join('\n\n')}`.slice(0, 4000));
    sent++;
  }
  await sql.query('update pmatches set notified_at = now() where owner = $2 and tender_id = any($1)', [rows.map((r) => r.id), owner]);
  return sent ? rows.length : 0;
}

// Общий прайс уже виден, а сверки у пользователя ещё нет (новый участник или первый вход после включения общего Альянса) —
// считаем сразу при открытии страницы, не дожидаясь сбора.
export async function ensureMatched(owner: string) {
  await ensureSchema();
  const [r] = await sql.query(
    `select exists (select 1 from pmatches where owner = $1) as has, exists (select 1 from ${CAT} c) as cat`, [owner]);
  if (r.cat && !r.has) await recompute(owner, { full: true }).catch(() => null);
}
