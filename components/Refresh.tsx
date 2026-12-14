'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

type Run = { status: string; conclusion: string | null; created_at: string; updated_at: string };
type St = { last_at: string | null; token: boolean; run: Run | null; fresh: number | null; error?: string | null; started?: boolean };

const ago = (iso: string | null) => {
  if (!iso) return 'ещё не было';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60e3);
  return m < 1 ? 'только что' : m < 60 ? `${m} мин назад` : m < 48 * 60 ? `${Math.round(m / 60)} ч назад` : `${Math.round(m / 1440)} дн назад`;
};
const running = (s: St | null) => !!s?.run && s.run.status !== 'completed';

// Кнопка «Обновить» в шапке: запускает сбор тендеров со всех порталов и показывает, как он идёт.
export default function Refresh() {
  const router = useRouter();
  const [s, setS] = useState<St | null>(null);
  const [msg, setMsg] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function load(): Promise<St | null> {
    const r = await fetch('/api/refresh', { cache: 'no-store' }).catch(() => null);
    if (!r?.ok) return null;
    const j = (await r.json()) as St;
    setS(j);
    return j;
  }
  // Пока сбор идёт — спрашиваем каждые 20 секунд; закончился — показываем итог и обновляем страницу.
  function watch(wasRunning: boolean) {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const j = await load();
      if (running(j)) return watch(true);
      if (wasRunning && j?.run) {
        setMsg(j.run.conclusion === 'success' ? `Готово: новых тендеров ${j.fresh ?? 0}` : 'Сбор закончился с ошибкой, часть данных могла не обновиться');
        router.refresh();
      }
    }, 20e3);
  }
  useEffect(() => {
    load().then((j) => { if (running(j)) watch(true); });
    return () => { if (timer.current) clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function go() {
    setMsg('');
    const r = await fetch('/api/refresh', { method: 'POST' });
    const j = await r.json().catch(() => ({}));
    if (j.error === 'no_token') return setMsg('Кнопка ещё не подключена: нужен ключ GitHub в настройках Vercel');
    if (!r.ok) return setMsg('Не получилось запустить сбор, попробуйте позже');
    setS(j);
    setMsg(j.started ? 'Сбор запущен, это займёт 5–10 минут' : running(j) ? 'Сбор уже идёт' : 'Сбор только что был, новые появятся при следующем');
    watch(true);
  }

  const busy = running(s);
  const title = `Последний сбор с порталов: ${ago(s?.last_at ?? null)}`;
  return (
    <div className="refresh" title={title}>
      <span className="muted small refresh-msg">{msg || (busy ? 'Идёт сбор…' : s ? `Сбор: ${ago(s.last_at)}` : '')}</span>
      <button className="btn small" onClick={go} disabled={busy}>{busy ? 'Обновляется…' : 'Обновить'}</button>
    </div>
  );
}
