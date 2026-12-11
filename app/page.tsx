import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import Board from './Board';

export default async function Home() {
  const user = await currentUser();
  if (!user) redirect('/login');
  return <Board user={user} />;
}
