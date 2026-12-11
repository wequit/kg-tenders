import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { currentUser } from '@/lib/auth';

// Админ подтверждает, делает админом или удаляет коллег.
export async function POST(req: NextRequest) {
  const me = await currentUser();
  if (me?.role !== 'admin') return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const form = await req.formData();
  const id = String(form.get('id')), action = String(form.get('action'));
  if (id === me.tg_id) return NextResponse.redirect(new URL('/team', req.url), 303);
  if (action === 'delete') await sql.query('delete from users where tg_id = $1', [id]);
  else if (['member', 'admin', 'pending'].includes(action)) await sql.query('update users set role = $2 where tg_id = $1', [id, action]);
  return NextResponse.redirect(new URL('/team', req.url), 303);
}
