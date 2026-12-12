// Короткий кеш в памяти серверной функции: тяжёлые выборки не повторяются при каждом переходе.
// Живёт, пока функция «тёплая»; после изменений данных кеш сбрасывается через clearMemo.
const store = new Map<string, { at: number; v: Promise<unknown> }>();

export function memo<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.v as Promise<T>;
  const v = fn().catch((e) => { store.delete(key); throw e; });
  store.set(key, { at: Date.now(), v });
  return v;
}

export function clearMemo(prefix = '') {
  for (const k of store.keys()) if (k.startsWith(prefix)) store.delete(k);
}
