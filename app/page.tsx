import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import Board from './Board';
import Shell from './Shell';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const user = await currentUser();
  if (!user) redirect('/login');
  if (user.role === 'pending') {
    return (
      <main className="login">
        <div className="card">
          <h1>Почти готово, {user.name}</h1>
          <p>Админ команды должен подтвердить ваш доступ. Напишите ему, а потом обновите страницу.</p>
          <form method="post" action="/api/logout"><button className="link">Выйти</button></form>
        </div>
      </main>
    );
  }
  return <Shell user={user.name} isAdmin={user.role === 'admin'}><Board user={user.name} /></Shell>;
}
