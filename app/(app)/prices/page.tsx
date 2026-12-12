import { redirect } from 'next/navigation';
import { memberUser } from '@/lib/auth';
import Prices from './Prices';

export const dynamic = 'force-dynamic';

export default async function PricesPage() {
  const me = await memberUser();
  if (!me) redirect('/login');
  return <><Prices /></>;
}
