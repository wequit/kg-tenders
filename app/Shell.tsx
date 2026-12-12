'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

const NAV: [string, string, string][] = [
  ['/', 'Все тендеры', 'M4 6h16M4 12h16M4 18h10'],
  ['/fit', 'Подходящие', 'M5 13l4 4L19 7'],
  ['/me', 'Моё', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9a7 7 0 0 1 14 0'],
  ['/analytics', 'Аналитика', 'M5 20V10m7 10V4m7 16v-7'],
  ['/prices', 'Прайсы', 'M4 4h10l6 6v10H4zM14 4v6h6'],
];

// Боковая панель: разделы сайта и профиль. На телефоне превращается в строку сверху.
export default function Shell({ user, isAdmin, children }: { user: string; isAdmin: boolean; children: React.ReactNode }) {
  const path = usePathname();
  const nav = isAdmin ? [...NAV, ['/team', 'Команда', 'M16 11a3 3 0 1 0 0-6M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm-6 9a6 6 0 0 1 12 0m4 0a6 6 0 0 0-3-5'] as [string, string, string]] : NAV;
  const on = (h: string) => (h === '/' ? path === '/' || path.startsWith('/t/') : path.startsWith(h));
  return (
    <div className="shell">
      <aside className="side">
        <a href="/" className="logo-word">Taptym</a>
        <nav>
          {nav.map(([h, n, d]) => (
            <a key={h} href={h} className={on(h) ? 'on' : ''}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
              <span>{n}</span>
            </a>
          ))}
        </nav>
        <Theme />
        <div className="side-me">
          <span className="avatar">{user.slice(0, 1).toUpperCase()}</span>
          <span className="side-name">{user}</span>
          <form method="post" action="/api/logout"><button className="link small">Выйти</button></form>
        </div>
      </aside>
      <div className="shell-main">{children}</div>
    </div>
  );
}

// Переключатель темы: светлая, тёмная или как в системе. Запоминается в браузере.
function Theme() {
  const [t, setT] = useState('system');
  useEffect(() => { setT(localStorage.getItem('taptym.theme') || 'system'); }, []);
  function pick(v: string) {
    setT(v);
    localStorage.setItem('taptym.theme', v);
    document.documentElement.dataset.theme = v === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : v;
  }
  return (
    <div className="theme-switch" title="Тема оформления">
      {[['light', '☀ Светлая'], ['dark', '☾ Тёмная'], ['system', 'Авто']].map(([v, n]) => (
        <button key={v} className={t === v ? 'on' : ''} onClick={() => pick(v)}>{n}</button>
      ))}
    </div>
  );
}
