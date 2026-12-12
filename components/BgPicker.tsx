'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Bg } from '@/lib/bg';
import { PRESETS, presetCss } from '@/lib/bgPresets';

type Photo = { id: string; color: string | null; alt: string; thumb: string; author: string; author_url: string };
const QUICK = ['Горы', 'Абстракция', 'Город ночью', 'Море', 'Лес', 'Минимализм', 'Космос', 'Градиент'];

// Выбор фона на странице «Настройки»: готовые градиенты и поиск фото на Unsplash. Фон личный, хранится на сервере.
export default function BgGallery({ bg }: { bg: Bg | null }) {
  const router = useRouter();
  const [cur, setCur] = useState<Bg | null>(bg);
  const [q, setQ] = useState('');
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [page, setPage] = useState(1);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');

  async function search(query: string, p = 1) {
    setErr(''); setBusy('search');
    const r = await fetch(`/api/bg?q=${encodeURIComponent(query)}&page=${p}`);
    const j = await r.json().catch(() => ({}));
    setBusy('');
    if (!r.ok) { setPhotos([]); return setErr(j.error === 'no_key' ? 'Поиск фото на Unsplash заработает после того, как в Vercel добавят ключ UNSPLASH_ACCESS_KEY. Готовые фоны выше работают и без него.' : `Не получилось: ${j.error || r.status}`); }
    setPage(p);
    setPhotos((old) => (p > 1 && old ? [...old, ...j.photos] : j.photos));
  }
  async function save(body: object, tag: string) {
    setBusy(tag); setErr('');
    const r = await fetch('/api/bg', { method: body ? 'POST' : 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    setBusy('');
    if (!r.ok) return setErr(`Не получилось: ${j.error || r.status}`);
    setCur(j.bg || null); router.refresh();
  }
  async function clear() {
    setBusy('clear');
    await fetch('/api/bg', { method: 'DELETE' });
    setBusy(''); setCur(null); router.refresh();
  }
  useEffect(() => { search(''); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="bgg">
      <div className="bgg-head"><h3>Готовые фоны</h3><span className="muted small">подобраны под стекло, работают всегда</span></div>
      <div className="bgg-grid">
        <button className={`bgg-item ${!cur ? 'on' : ''}`} onClick={clear} disabled={busy === 'clear'}>
          <i className="bgg-default" /><span>Стандартный</span>
        </button>
        {PRESETS.map((p) => (
          <button key={p.id} className={`bgg-item ${cur?.preset === p.id ? 'on' : ''}`} onClick={() => save({ preset: p.id }, p.id)}>
            <i style={{ background: p.css }} /><span>{busy === p.id ? 'Ставлю…' : p.name}</span>
          </button>
        ))}
      </div>

      <div className="bgg-head"><h3>Фото с Unsplash</h3>
        <span className="muted small">Фото: <a href="https://unsplash.com/?utm_source=taptym&utm_medium=referral" target="_blank" rel="noreferrer">Unsplash</a></span></div>
      <form onSubmit={(e) => { e.preventDefault(); search(q); }} className="bgg-search">
        <input className="inp" placeholder="Поиск фото: горы, море, город, абстракция…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn">Найти</button>
      </form>
      <div className="chips small">{QUICK.map((x) => <button key={x} className="chip" onClick={() => { setQ(x); search(x); }}>{x}</button>)}</div>
      {err && <div className="note-box">{err}</div>}
      <div className="bgg-grid photos">
        {photos?.map((p) => (
          <button key={p.id} className={`bgg-item ${cur?.id === p.id ? 'on' : ''}`} style={{ backgroundColor: p.color || undefined }} onClick={() => save({ id: p.id }, p.id)} title={p.alt}>
            <img src={p.thumb} alt={p.alt} loading="lazy" />
            <span>{busy === p.id ? 'Ставлю…' : p.author}</span>
          </button>
        ))}
        {busy === 'search' && !photos?.length && Array.from({ length: 6 }, (_, i) => <span key={i} className="bgg-item sk" />)}
      </div>
      {!!photos?.length && <div><button className="btn" disabled={busy === 'search'} onClick={() => search(q, page + 1)}>Показать ещё</button></div>}
    </div>
  );
}

// Фон на весь экран под стеклом и подпись автора фото (требование Unsplash).
export function BgLayer({ bg }: { bg: Bg | null }) {
  if (!bg) return null;
  const css = bg.preset ? presetCss(bg.preset) : null;
  if (bg.preset && !css) return null;
  return (
    <>
      <div className={`bg-photo${css ? ' preset' : ''}`} style={css ? { background: css } : { backgroundImage: `url("${bg.url}")`, backgroundColor: bg.color || undefined }} aria-hidden />
      {!css && (
        <div className="bg-credit">
          Фото: <a href={bg.author_url} target="_blank" rel="noreferrer">{bg.author}</a> · <a href={bg.photo_url} target="_blank" rel="noreferrer">Unsplash</a>
        </div>
      )}
    </>
  );
}
