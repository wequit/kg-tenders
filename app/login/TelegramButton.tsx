'use client';

import { useEffect, useRef, useState } from 'react';

// Вход через бота: открываем t.me/<бот>?start=<код>, человек жмёт Start, сайт ждёт подтверждения.
export default function TelegramButton() {
  const [state, setState] = useState<'idle' | 'wait' | 'err'>('idle');
  const [link, setLink] = useState('');
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  async function start() {
    const win = window.open('', '_blank');
    const r = await fetch('/api/auth/start', { method: 'POST' });
    if (!r.ok) { win?.close(); return setState('err'); }
    const { code, bot } = await r.json();
    const url = `https://t.me/${bot}?start=${code}`;
    setLink(url);
    if (win) win.location.href = url; else location.href = url;
    setState('wait');
    const t0 = Date.now();
    timer.current = setInterval(async () => {
      if (Date.now() - t0 > 15 * 60e3) { clearInterval(timer.current!); return setState('idle'); }
      const c = await fetch(`/api/auth/check?code=${code}`).then((x) => x.json()).catch(() => ({ ok: false }));
      if (c.ok) { clearInterval(timer.current!); location.href = '/'; }
    }, 2000);
  }

  return (
    <div className="tgbox">
      <button className="auth-icon tg" onClick={start} title="Войти через Telegram" aria-label="Войти через Telegram">
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#fff" /><path fill="#2AABEE" d="M5.4 11.7 16.9 7.3c.5-.2 1 .1.8.9l-2 9.3c-.1.6-.5.8-1.1.5l-3-2.2-1.4 1.4c-.2.2-.3.3-.6.3l.2-3.1 5.6-5.1c.2-.2 0-.3-.4-.1l-6.9 4.3-3-.9c-.6-.2-.7-.6.3-1z" /></svg>
      </button>
      {state === 'wait' && (
        <p className="muted small">Откроется бот. Нажмите в нём <b>Start</b> (или «Запустить»), и эта страница сама вас пустит.
          {' '}Если бот не открылся, <a href={link} target="_blank" rel="noreferrer">нажмите сюда</a>.</p>
      )}
      {state === 'err' && <p className="err">Не получилось начать вход. Обновите страницу.</p>}
    </div>
  );
}
