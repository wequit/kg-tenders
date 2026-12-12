'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

// Сердечко «В избранное»: на карточке и на странице тендера.
export function Heart({ on }: { on: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 7.9 3.6 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.4 0 5.6 3.4 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z" />
    </svg>
  );
}

export async function saveFav(id: string, on: boolean) {
  await fetch('/api/fav', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, on }) });
  try { sessionStorage.removeItem('taptym.fav'); } catch { /* */ }
}

export default function FavButton({ id, initial, label = false }: { id: string; initial: boolean; label?: boolean }) {
  const [on, setOn] = useState(initial);
  const router = useRouter();
  return (
    <button className={`fav ${on ? 'on' : ''} ${label ? 'with-label' : ''}`} title={on ? 'Убрать из избранного' : 'В избранное'} aria-pressed={on}
      onClick={() => { setOn(!on); saveFav(id, !on).then(() => router.refresh()); }}>
      <Heart on={on} />{label && <span>{on ? 'В избранном' : 'В избранное'}</span>}
    </button>
  );
}
