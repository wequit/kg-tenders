import { redirect } from 'next/navigation';
import { memberUser } from '@/lib/auth';
import Prices from './Prices';

export const dynamic = 'force-dynamic';

export default async function PricesPage() {
  if (!(await memberUser())) redirect('/login');
  return (
    <div className="app">
      <header className="topbar">
        <a href="/" className="logo"><span className="logo-mark">T</span>Taptym</a>
        <a href="/" className="back">← Все тендеры</a>
      </header>
      <Prices />
    </div>
  );
}
