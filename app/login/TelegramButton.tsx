'use client';

import { useEffect, useRef } from 'react';

// Кнопка «Войти через Telegram»: виджет вставляет iframe рядом со своим script, поэтому добавляем его в нужный div.
export default function TelegramButton({ bot }: { bot: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const s = document.createElement('script');
    s.src = 'https://telegram.org/js/telegram-widget.js?22';
    s.async = true;
    s.setAttribute('data-telegram-login', bot);
    s.setAttribute('data-size', 'large');
    s.setAttribute('data-radius', '8');
    s.setAttribute('data-auth-url', '/api/auth/telegram');
    s.setAttribute('data-request-access', 'write');
    ref.current?.replaceChildren(s);
  }, [bot]);
  return <div ref={ref} style={{ minHeight: 48 }} />;
}
