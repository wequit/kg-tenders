import { NextResponse } from 'next/server';
import { memberUser } from '@/lib/auth';
import { sql, ensureSchema } from '@/lib/db';
import { hasGhToken, lastRun, dispatch } from '@/lib/gh';
import { clearMemo } from '@/lib/memo';

export const dynamic = 'force-dynamic';

// Состояние сбора: когда сайт последний раз получил тендеры, идёт ли сбор сейчас, сколько новых он принёс.
async function state() {
  await ensureSchema();
  const [{ at }] = await sql.query('select max(at) as at from runs');
  const token = hasGhToken();
  let run = null, error: string | null = null;
  if (token) { try { run = await lastRun(); } catch (e) { error = String((e as Error).message); } }
  let fresh: number | null = null;
  if (run) {
    const [r] = await sql.query('select count(*)::int as n from tenders where first_seen >= $1 and deadline > now()', [run.created_at]);
    fresh = r.n;
    // Сбор только что закончился — сбрасываем кеш списков, чтобы новые тендеры появились сразу.
    if (run.status === 'completed' && Date.now() - Date.parse(run.updated_at) < 10 * 60e3) clearMemo('');
  }
  return { last_at: at, token, run, fresh, error };
}

export async function GET() {
  if (!(await memberUser())) return NextResponse.json({ error: 'auth' }, { status: 401 });
  return NextResponse.json(await state());
}

// Запустить сбор. Если сбор уже идёт или запускался меньше 10 минут назад — второй не запускаем.
export async function POST() {
  if (!(await memberUser())) return NextResponse.json({ error: 'auth' }, { status: 401 });
  if (!hasGhToken()) return NextResponse.json({ error: 'no_token' }, { status: 503 });
  try {
    const run = await lastRun();
    const busy = run && (run.status !== 'completed' || Date.now() - Date.parse(run.created_at) < 10 * 60e3);
    if (!busy) await dispatch();
    return NextResponse.json({ started: !busy, ...(await state()) });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 502 });
  }
}
