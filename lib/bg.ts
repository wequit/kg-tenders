import { sql } from './db';

// Личный фон сайта из Unsplash: что выбрал пользователь (хранится в settings под ключом bg:<id>).
// preset — готовый градиент (без автора), иначе фото Unsplash.
export type Bg = { id: string; url: string; color: string | null; author: string; author_url: string; photo_url: string; preset?: string };

export async function getBg(owner: string): Promise<Bg | null> {
  try {
    const [row] = await sql.query('select v from settings where k = $1', [`bg:${owner}`]);
    return (row?.v as Bg) || null;
  } catch { return null; }
}
