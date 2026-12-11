export const fmtMoney = (v: number | null | undefined) => (v == null ? '—' : Math.round(v).toLocaleString('ru-RU'));
export const fmtDate = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleString('ru-RU', { timeZone: 'Asia/Bishkek', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
export const fmtDateLong = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleString('ru-RU', { timeZone: 'Asia/Bishkek', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '—';
export const daysLeft = (s: string | null | undefined) => (s ? (Date.parse(s) - Date.now()) / 864e5 : 0);
export function leftLabel(d: number) {
  if (d < 0) return 'Подача закрыта';
  if (d < 1) return `${Math.max(1, Math.round(d * 24))} ч`;
  const n = Math.floor(d);
  return `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'день' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'дня' : 'дней'}`;
}
export const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е');
