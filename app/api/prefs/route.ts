import { NextRequest, NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { memberUser } from '@/lib/auth';

// Личные настройки уведомлений (форма на странице «Моё»).
export async function POST(req: NextRequest) {
  const me = await memberUser();
  if (!me) return NextResponse.redirect(new URL('/login', req.url), 303);
  await ensureSchema();
  const f = await req.formData();
  const min = Number(f.get('min_profit'));
  await sql.query(
    `insert into user_prefs (tg_id, notify, min_profit) values ($1, $2, $3)
     on conflict (tg_id) do update set notify = $2, min_profit = $3`,
    [me.tg_id, f.get('notify') === 'on', f.get('min_profit') && isFinite(min) && min >= 0 ? min : null]);
  return NextResponse.redirect(new URL('/me?saved=1', req.url), 303);
}
