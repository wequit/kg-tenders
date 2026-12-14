// Запуск сбора тендеров (GitHub Actions, collect.yml) с сайта по кнопке «Обновить».
// Нужен ключ GITHUB_TOKEN в Vercel: fine-grained токен на репозиторий с правом Actions: Read and write.
const REPO = () => process.env.GITHUB_REPO || 'wequit/kg-tenders';
const WF = 'collect.yml';
export const hasGhToken = () => !!process.env.GITHUB_TOKEN;

async function gh(path: string, init: RequestInit = {}) {
  return fetch(`https://api.github.com/repos/${REPO()}${path}`, {
    ...init, cache: 'no-store',
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'taptym', ...(init.headers || {}) },
  });
}

export type GhRun = { id: number; status: string; conclusion: string | null; created_at: string; updated_at: string; event: string };
// Последний запуск сбора (плановый или по кнопке).
export async function lastRun(): Promise<GhRun | null> {
  const r = await gh(`/actions/workflows/${WF}/runs?per_page=1`);
  if (!r.ok) throw new Error(`GitHub ${r.status}`);
  const j = await r.json();
  const x = j.workflow_runs?.[0];
  return x ? { id: x.id, status: x.status, conclusion: x.conclusion, created_at: x.created_at, updated_at: x.updated_at, event: x.event } : null;
}
export async function dispatch() {
  const r = await gh(`/actions/workflows/${WF}/dispatches`, { method: 'POST', body: JSON.stringify({ ref: 'main' }), headers: { 'Content-Type': 'application/json' } });
  if (r.status !== 204) throw new Error(`GitHub ${r.status}: ${(await r.text()).slice(0, 200)}`);
}
