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
      <button className="tgbtn" onClick={start}>Войти через Telegram</button>
      {state === 'wait' && (
        <p className="muted">Откроется бот. Нажмите в нём <b>Start</b> (или «Запустить»), и эта страница сама вас пустит.
          {' '}Если бот не открылся, <a href={link} target="_blank" rel="noreferrer">нажмите сюда</a>.</p>
      )}
      {state === 'err' && <p className="err">Не получилось начать вход. Обновите страницу.</p>}
    </div>
  );
}
