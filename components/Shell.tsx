'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BgLayer } from './BgPicker';
import Refresh from './Refresh';
import type { Bg } from '@/lib/bg';

const NAV: [string, string, string][] = [
  ['/', 'Все тендеры', 'M4 6h16M4 12h16M4 18h10'],
  ['/fit', 'Подходящие', 'M5 13l4 4L19 7'],
  ['/me', 'Моё', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9a7 7 0 0 1 14 0'],
  ['/analytics', 'Аналитика', 'M5 20V10m7 10V4m7 16v-7'],
  ['/prices', 'Прайсы', 'M4 4h10l6 6v10H4zM14 4v6h6'],
];
const SETTINGS: [string, string, string] = ['/settings', 'Настройки', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7.4-3a7.4 7.4 0 0 0-.1-1.3l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-2.2-1.3L14.3 2h-4l-.4 2.6a7.5 7.5 0 0 0-2.2 1.3l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.6l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 2.2 1.3l.4 2.6h4l.4-2.6a7.5 7.5 0 0 0 2.2-1.3l2.4 1 2-3.4-2-1.6c.1-.4.1-.9.1-1.3z'];
const TEAM: [string, string, string] = ['/team', 'Команда', 'M16 11a3 3 0 1 0 0-6M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm-6 9a6 6 0 0 1 12 0m4 0a6 6 0 0 0-3-5'];

export const Icon = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);

// Каркас сайта: сайдбар с разделами и шапка с переключателем темы.
// Переходы через <Link> — без перезагрузки страницы, сайдбар и шапка остаются на месте.
// Разделы подгружаются заранее (prefetch) и держатся в кеше браузера 5 минут — переключение мгновенное.
export default function Shell({ user, isAdmin, guest = false, bg: bg0 = null, children }: { user: string; isAdmin: boolean; guest?: boolean; bg?: Bg | null; children: React.ReactNode }) {
  const path = usePathname();
  // Сколько страниц открыто в этой вкладке — для кнопки «Назад».
  useEffect(() => { sessionStorage.setItem('taptym.nav', String(Number(sessionStorage.getItem('taptym.nav') || 0) + 1)); }, [path]);
  const bg = bg0;   // меняется на странице «Настройки», после выбора страница обновляется
  // Гостю — только список тендеров.
  const nav = guest ? NAV.slice(0, 1) : isAdmin ? [...NAV, TEAM] : NAV;
  const on = (h: string) => (h === '/' ? path === '/' || path.startsWith('/t/') : path.startsWith(h));
  const bottom = guest ? [] : [SETTINGS];   // настройки — внизу сайдбара, отдельно от разделов
  const title = path.startsWith('/t/') ? 'Тендер' : [...nav, ...bottom].find(([h]) => on(h))?.[1] || '';
  return (
    <div className={`shell${bg ? ' has-bg' : ''}`}>
      <BgLayer bg={bg} />
      <aside className="side">
        <Link href="/" className="logo-word">Taptym</Link>
        <nav>
          {nav.map(([h, n, d]) => (
            <Link key={h} href={h} prefetch className={on(h) ? 'on' : ''}><Icon d={d} /><span>{n}</span></Link>
          ))}
        </nav>
        {!!bottom.length && (
          <nav className="side-bottom">
            {bottom.map(([h, n, d]) => <Link key={h} href={h} prefetch className={on(h) ? 'on' : ''}><Icon d={d} /><span>{n}</span></Link>)}
          </nav>
        )}
        <div className="side-me">
          <span className="avatar">{user.slice(0, 1).toUpperCase()}</span>
          <span className="side-name">{user}</span>
          <form method="post" action="/api/logout"><button className="link small">{guest ? 'Войти' : 'Выйти'}</button></form>
        </div>
      </aside>
      <div className="shell-main">
        <header className="hdr">
          {path.startsWith('/t/') ? <Back /> : <b className="hdr-title">{title}</b>}
          <div className="hdr-tools">
            {!guest && <Refresh />}
            <Theme />
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}

// Переключатель темы: светлая, тёмная или как в системе. Запоминается в браузере.
const THEMES: [string, string, string][] = [
  ['light', 'Светлая', 'M12 4V2m0 20v-2m8-8h2M2 12h2m13.7-5.7 1.4-1.4M4.9 19.1l1.4-1.4m0-11.4L4.9 4.9m14.2 14.2-1.4-1.4M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z'],
  ['dark', 'Тёмная', 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z'],
  ['system', 'Как в системе', 'M3 5h18v11H3zM8 21h8m-4-5v5'],
];
// «Назад» — туда, откуда пришли (список, «Подходящие», «Моё»…); если страницу открыли по ссылке — на список.
function Back() {
  const router = useRouter();
  // Шаги внутри сайта считает Shell (taptym.nav); первый экран вкладки — назад некуда, ведём на список.
  const go = () => (Number(sessionStorage.getItem('taptym.nav') || 0) > 1 ? router.back() : router.push('/'));
  return <button className="hdr-back" onClick={go}>← Назад</button>;
}

export function Theme() {
  const [t, setT] = useState('system');
  useEffect(() => { setT(localStorage.getItem('taptym.theme') || 'system'); }, []);
  function pick(v: string) {
    setT(v);
    localStorage.setItem('taptym.theme', v);
    document.documentElement.dataset.theme = v === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : v;
  }
  return (
    <div className="seg" role="group" aria-label="Тема оформления">
      {THEMES.map(([v, n, d]) => (
        <button key={v} className={t === v ? 'on' : ''} onClick={() => pick(v)} title={n} aria-label={n}><Icon d={d} size={16} /></button>
      ))}
    </div>
  );
}
