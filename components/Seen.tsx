'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

// «Просмотрено»: тендер засчитывается не за заход-выход, а когда его правда смотрели —
// прокрутили страницу на заметную глубину и пробыли на ней несколько секунд (считается только время, пока вкладка на экране).
// Короткую страницу без прокрутки засчитываем по времени, открытие ссылки «на портал» или файла ТЗ — сразу.
const KEY = 'taptym.seen';
const MIN_SEC = 6;           // минимум секунд на странице вместе с прокруткой
const MIN_DEPTH = 0.35;      // доля прокрутки страницы
const MIN_PX = 900;          // или столько пикселей вниз на длинной странице
const SHORT_SEC = 15;        // страница почти без прокрутки — хватит времени

export function readSeen(): Set<string> {
  try { const c = sessionStorage.getItem(KEY); return new Set(c ? JSON.parse(c) : []); } catch { return new Set(); }
}
export function writeSeen(s: Set<string>) { try { sessionStorage.setItem(KEY, JSON.stringify([...s])); } catch { /* */ } }

export async function saveSeen(id: string, on: boolean) {
  const s = readSeen(); if (on) s.add(id); else s.delete(id); writeSeen(s);
  await fetch('/api/seen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, on }) });
}

export function Eye({ on = true }: { on?: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1.5 12S5.5 4.5 12 4.5 22.5 12 22.5 12 18.5 19.5 12 19.5 1.5 12 1.5 12z" /><circle cx="12" cy="12" r="3" fill={on ? 'currentColor' : 'none'} />
    </svg>
  );
}

// На странице тендера: сам следит за прокруткой и временем, плюс кнопка, чтобы отметить или снять отметку вручную.
export function SeenTracker({ id, initial }: { id: string; initial: boolean }) {
  const [on, setOn] = useState(initial);
  const done = useRef(initial);
  const router = useRouter();

  useEffect(() => {
    if (done.current) return;
    let sec = 0, depth = 0, px = 0;
    const mark = () => {
      if (done.current) return;
      done.current = true; setOn(true); saveSeen(id, true);
    };
    const check = () => {
      const range = document.documentElement.scrollHeight - window.innerHeight;
      if (range < 250) { if (sec >= SHORT_SEC) mark(); return; }
      if (sec >= MIN_SEC && (depth >= MIN_DEPTH || px >= MIN_PX)) mark();
    };
    const onScroll = () => {
      const range = document.documentElement.scrollHeight - window.innerHeight;
      px = Math.max(px, window.scrollY);
      if (range > 0) depth = Math.max(depth, window.scrollY / range);
      check();
    };
    const tick = setInterval(() => { if (document.visibilityState === 'visible') { sec++; check(); } }, 1000);
    // Открыл портал или файл ТЗ — точно смотрел.
    const onClick = (e: MouseEvent) => { if ((e.target as HTMLElement)?.closest?.('main a[target="_blank"]')) mark(); };
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('click', onClick, true);
    return () => { clearInterval(tick); window.removeEventListener('scroll', onScroll); document.removeEventListener('click', onClick, true); };
  }, [id]);

  return (
    <button className={`seen-btn ${on ? 'on' : ''}`} aria-pressed={on}
      title={on ? 'Снять отметку «Просмотрено»' : 'Отметится сама, когда пролистаете страницу. Можно отметить вручную.'}
      onClick={() => { const v = !on; done.current = true; setOn(v); saveSeen(id, v).then(() => router.refresh()); }}>
      <Eye on={on} /><span>{on ? 'Просмотрено' : 'Не просмотрено'}</span>
    </button>
  );
}

// Значок в списках («Подходящие»): строка с ним приглушается через CSS (:has). Учитывает отметки, сделанные только что, до обновления страницы.
export function SeenMark({ id, initial }: { id: string; initial: boolean }) {
  const [on, setOn] = useState(initial);
  useEffect(() => { if (!initial && readSeen().has(id)) setOn(true); }, [id, initial]);
  if (!on) return null;
  return <span className="seen-mark" title="Вы уже смотрели этот тендер"><Eye /></span>;
}

// Переключатель «Скрыть просмотренные» для серверных страниц: хранится в куке, чтобы держался между заходами.
export function HideSeenToggle({ on, count }: { on: boolean; count: number }) {
  const router = useRouter();
  return (
    <label className="seen-toggle">
      <input type="checkbox" checked={on} onChange={(e) => {
        document.cookie = `hide_seen=${e.target.checked ? 1 : 0}; path=/; max-age=31536000; samesite=lax`;
        router.refresh();
      }} />
      <span>Скрыть просмотренные{count ? ` (${count})` : ''}</span>
    </label>
  );
}
