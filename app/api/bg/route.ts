import { NextRequest, NextResponse } from 'next/server';
import { sql, ensureSchema } from '@/lib/db';
import { memberUser } from '@/lib/auth';
import type { Bg } from '@/lib/bg';
import { presetCss } from '@/lib/bgPresets';

// Фон из Unsplash. Ключ только на сервере (env UNSPLASH_ACCESS_KEY), браузер ходит сюда.
// GET ?q=&page= — поиск, POST {preset} — готовый градиент, POST {id} — выбрать фото (с отметкой скачивания, как требует Unsplash), DELETE — убрать фон.
const API = 'https://api.unsplash.com';
const UTM = 'utm_source=taptym&utm_medium=referral';
const key = () => process.env.UNSPLASH_ACCESS_KEY;
const call = (path: string) => fetch(`${API}${path}`, { headers: { Authorization: `Client-ID ${key()}`, 'Accept-Version': 'v1' }, cache: 'no-store' });

type Photo = { id: string; color: string | null; alt_description: string | null; urls: { raw: string; small: string }; links: { html: string; download_location: string };
  user: { name: string; links: { html: string } } };
const view = (p: Photo) => ({
  id: p.id, color: p.color, alt: p.alt_description || '', thumb: p.urls.small,
  author: p.user.name, author_url: `${p.user.links.html}?${UTM}`, photo_url: `${p.links.html}?${UTM}`,
});

export async function GET(req: NextRequest) {
  if (!(await memberUser())) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!key()) return NextResponse.json({ error: 'no_key' }, { status: 503 });
  const q = (req.nextUrl.searchParams.get('q') || '').trim().slice(0, 80);
  const page = Math.max(1, Math.min(20, Number(req.nextUrl.searchParams.get('page')) || 1));
  const r = q
    ? await call(`/search/photos?query=${encodeURIComponent(q)}&per_page=18&page=${page}&orientation=landscape&content_filter=high`)
    : await call(`/topics/wallpapers/photos?per_page=18&page=${page}&orientation=landscape`);
  if (!r.ok) return NextResponse.json({ error: `unsplash ${r.status}` }, { status: 502 });
  const j = await r.json();
  const list: Photo[] = Array.isArray(j) ? j : j.results || [];
  return NextResponse.json({ photos: list.map(view), total: Array.isArray(j) ? null : j.total });
}

export async function POST(req: NextRequest) {
  const me = await memberUser();
  if (!me) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { id, preset } = (await req.json()) as { id?: string; preset?: string };
  if (preset) {
    if (!presetCss(preset)) return NextResponse.json({ error: 'bad request' }, { status: 400 });
    const bg: Bg = { id: `preset:${preset}`, preset, url: '', color: null, author: '', author_url: '', photo_url: '' };
    await ensureSchema();
    await sql.query('insert into settings (k, v) values ($1, $2) on conflict (k) do update set v = $2', [`bg:${me.tg_id}`, JSON.stringify(bg)]);
    return NextResponse.json({ ok: true, bg });
  }
  if (!key()) return NextResponse.json({ error: 'no_key' }, { status: 503 });
  if (!id || !/^[\w-]{3,40}$/.test(id)) return NextResponse.json({ error: 'bad request' }, { status: 400 });
  const r = await call(`/photos/${id}`);
  if (!r.ok) return NextResponse.json({ error: `unsplash ${r.status}` }, { status: 502 });
  const p = (await r.json()) as Photo;
  // Отметка «скачивания» — обязательна по правилам Unsplash, когда фото начинают использовать.
  await call(p.links.download_location.replace(API, '')).catch(() => null);
  const v = view(p);
  const bg: Bg = { id: p.id, url: `${p.urls.raw}&w=2400&q=80&auto=format&fit=crop`, color: p.color, author: v.author, author_url: v.author_url, photo_url: v.photo_url };
  await ensureSchema();
  await sql.query('insert into settings (k, v) values ($1, $2) on conflict (k) do update set v = $2', [`bg:${me.tg_id}`, JSON.stringify(bg)]);
  return NextResponse.json({ ok: true, bg });
}

export async function DELETE() {
  const me = await memberUser();
  if (!me) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await sql.query('delete from settings where k = $1', [`bg:${me.tg_id}`]);
  return NextResponse.json({ ok: true });
}
