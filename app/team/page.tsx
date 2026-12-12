import { redirect } from 'next/navigation';
import { sql } from '@/lib/db';
import { currentUser } from '@/lib/auth';
import Shell from '../Shell';

export const dynamic = 'force-dynamic';
const ROLE: Record<string, string> = { admin: 'Админ', member: 'Участник', pending: 'Ждёт подтверждения' };

export default async function Team() {
  const me = await currentUser();
  if (me?.role !== 'admin') redirect('/');
  const users = await sql.query("select tg_id::text, name, username, role, last_login from users order by role = 'pending' desc, name");
  return (
    <Shell user={me.name} isAdmin>
    <main className="page">
      <h1>Команда</h1>
      <p className="muted">Коллега входит через Telegram на сайте, после этого появляется здесь. Нажмите «Подтвердить», и он увидит тендеры.</p>
      <table>
        <thead><tr><th>Имя</th><th>Telegram</th><th>Роль</th><th /></tr></thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.tg_id}>
              <td>{u.name}</td>
              <td>{u.username ? <a href={`https://t.me/${u.username}`}>@{u.username}</a> : '—'}</td>
              <td>{ROLE[u.role]}</td>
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
          ))}
        </tbody>
      </table>
    </main>
    </Shell>
  );
}
