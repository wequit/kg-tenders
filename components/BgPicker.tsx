'use client';

import { useEffect, useRef, useState } from 'react';
import type { Bg } from '@/lib/bg';

type Photo = { id: string; color: string | null; alt: string; thumb: string; author: string; author_url: string };
const QUICK = ['Горы', 'Абстракция', 'Город ночью', 'Море', 'Лес', 'Минимализм', 'Космос', 'Градиент'];

// Кнопка в шапке: поиск фото на Unsplash и выбор фона. Фон личный, хранится на сервере.
export default function BgPicker({ bg, onChange }: { bg: Bg | null; onChange: (b: Bg | null) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [page, setPage] = useState(1);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const box = useRef<HTMLDivElement>(null);

  async function search(query: string, p = 1) {
    setErr(''); setBusy('search');
    const r = await fetch(`/api/bg?q=${encodeURIComponent(query)}&page=${p}`);
    const j = await r.json().catch(() => ({}));
    setBusy('');
    if (!r.ok) return setErr(j.error === 'no_key' ? 'Фон из Unsplash ещё не подключён: нужен ключ UNSPLASH_ACCESS_KEY в настройках Vercel.' : `Не получилось: ${j.error || r.status}`);
    setPage(p);
    setPhotos((old) => (p > 1 && old ? [...old, ...j.photos] : j.photos));
  }
  async function pick(id: string) {
    setBusy(id);
    const r = await fetch('/api/bg', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
    const j = await r.json().catch(() => ({}));
    setBusy('');
    if (r.ok) onChange(j.bg); else setErr(`Не получилось: ${j.error || r.status}`);
  }
  async function clear() {
    setBusy('clear');
    await fetch('/api/bg', { method: 'DELETE' });
    setBusy(''); onChange(null);
  }

  useEffect(() => {
    if (!open) return;
    if (!photos) search('');
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="bgp" ref={box}>
      <button className={`bgp-btn ${open ? 'on' : ''}`} onClick={() => setOpen(!open)} title="Фон" aria-label="Фон">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="2" /><path d="m21 16-5-5L5 20" />
        </svg>
      </button>
      {open && (
        <div className="bgp-pop">
          <form onSubmit={(e) => { e.preventDefault(); search(q); }} className="bgp-search">
            <input className="inp" autoFocus placeholder="Поиск фото: горы, море, город…" value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn sm">Найти</button>
          </form>
          <div className="chips small">{QUICK.map((x) => <button key={x} className="chip" onClick={() => { setQ(x); search(x); }}>{x}</button>)}</div>
          {err && <p className="bgp-err">{err}</p>}
          <div className="bgp-grid">
            {photos?.map((p) => (
              <button key={p.id} className={`bgp-item ${bg?.id === p.id ? 'on' : ''}`} style={{ backgroundColor: p.color || undefined }} onClick={() => pick(p.id)} title={`${p.alt} — ${p.author}`}>
                <img src={p.thumb} alt={p.alt} loading="lazy" />
                <span>{busy === p.id ? 'Ставлю…' : p.author}</span>
              </button>
            ))}
            {busy === 'search' && !photos?.length && Array.from({ length: 9 }, (_, i) => <span key={i} className="bgp-item sk" />)}
          </div>
          <div className="bgp-foot">
            {!!photos?.length && <button className="btn sm" disabled={busy === 'search'} onClick={() => search(q, page + 1)}>Ещё</button>}
            {bg && <button className="btn sm" disabled={busy === 'clear'} onClick={clear}>Убрать фон</button>}
            <span className="muted small">Фото: <a href="https://unsplash.com/?utm_source=taptym&utm_medium=referral" target="_blank" rel="noreferrer">Unsplash</a></span>
          </div>
        </div>
      )}
    </div>
  );
}

// Фон и подпись автора (требование Unsplash).
export function BgLayer({ bg }: { bg: Bg | null }) {
  if (!bg) return null;
  return (
    <>
      <div className="bg-photo" style={{ backgroundImage: `url("${bg.url}")`, backgroundColor: bg.color || undefined }} aria-hidden />
      <div className="bg-credit">
        Фото: <a href={bg.author_url} target="_blank" rel="noreferrer">{bg.author}</a> · <a href={bg.photo_url} target="_blank" rel="noreferrer">Unsplash</a>
      </div>
    </>
  );
}
