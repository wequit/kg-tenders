import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import Shell from '@/components/Shell';
import { getBg } from '@/lib/bg';

// Общий каркас всех разделов: сайдбар и шапка рисуются один раз и не перезагружаются при переходах,
// меняется только область контента (и скелетон показывается только там).
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect('/login');
  if (user.role === 'pending') return <>{children}</>;
  const bg = user.role === 'guest' ? null : await getBg(user.tg_id);
  return <Shell user={user.name} isAdmin={user.role === 'admin'} guest={user.role === 'guest'} bg={bg}>{children}</Shell>;
}
