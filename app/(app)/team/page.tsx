import { redirect } from 'next/navigation';
import { sql } from '@/lib/db';
import { currentUser } from '@/lib/auth';
import { PageHead, Pill, Tile, type Tone } from '@/components/ui';
import { fmtDateLong } from '@/lib/fmt';

export const dynamic = 'force-dynamic';
const ROLE: Record<string, [string, Tone]> = { admin: ['Админ', 'accent'], member: ['Участник', 'neutral'], pending: ['Ждёт подтверждения', 'warn'] };

export default async function Team() {
  const me = await currentUser();
  if (me?.role !== 'admin') redirect('/');
  const users = await sql.query("select tg_id::text, name, username, email, google_sub is not null as google, role, last_login from users order by role = 'pending' desc, name");
  const n = (r: string) => users.filter((u) => u.role === r).length;
  return (
    <div className="pg">
      <PageHead title="Команда" sub="Коллега входит через Telegram, Google или почту и появляется здесь. Вход по почте и Telegram нужно подтвердить, Google — сразу участник." />
      <div className="kpis">
        <Tile value={users.length} label="всего в команде" />
        <Tile value={n('admin')} label="админов" />
        <Tile value={n('pending')} label="ждут подтверждения" />
      </div>
      <section className="panel">
        <table className="rows">
          <thead><tr><th>Имя</th><th>Вход</th><th>Роль</th><th>Был на сайте</th><th /></tr></thead>
          <tbody>
            {users.map((u) => {
              const [rn, tone] = ROLE[u.role] || [u.role, 'neutral' as Tone];
              return (
                <tr key={u.tg_id}>
                  <td><span className="t-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><span className="avatar sm">{String(u.name || '?').slice(0, 1).toUpperCase()}</span>{u.name}</span></td>
                  <td className="small">{u.username ? <a href={`https://t.me/${u.username}`}>Telegram @{u.username}</a> : u.email ? `${u.google ? 'Google' : 'Почта'}: ${u.email}` : Number(u.tg_id) > 0 ? 'Telegram' : '—'}</td>
                  <td><Pill tone={tone}>{rn}</Pill></td>
                  <td className="small muted nowrap">{u.last_login ? fmtDateLong(u.last_login) : '—'}</td>
                  <td>
                    {u.tg_id !== me.tg_id && (
                      <form method="post" action="/api/team" className="actions">
                        <input type="hidden" name="id" value={u.tg_id} />
                        {u.role === 'pending' && <button name="action" value="member">Подтвердить</button>}
                        {u.role === 'member' && <button name="action" value="admin">Сделать админом</button>}
                        {u.role === 'admin' && <button name="action" value="member">Снять админа</button>}
                        <button name="action" value="delete" className="danger">Удалить</button>
                      </form>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
