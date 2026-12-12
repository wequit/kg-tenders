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
// Крупные суммы коротко: 5 473 041 490 → «5,47 млрд», 12 400 000 → «12,4 млн».
export function fmtBig(v: number | null | undefined) {
  if (v == null) return '—';
  const f = (x: number) => x.toLocaleString('ru-RU', { maximumFractionDigits: x >= 100 ? 0 : x >= 10 ? 1 : 2 });
  if (Math.abs(v) >= 1e9) return `${f(v / 1e9)} млрд`;
  if (Math.abs(v) >= 1e6) return `${f(v / 1e6)} млн`;
  return fmtMoney(v);
}

// Поиск: слово без окончания («дроны» → «дрон», «камеры» → «камер») и синонимы.
const ENDING = /(ами|ями|ого|его|ому|ему|ов|ев|ей|ам|ям|ах|ях|ой|ый|ий|ая|яя|ое|ее|ые|ие|ую|юю|ы|и|а|я|о|е|у|ю|ь|й)$/;
export const stemWord = (w: string) => {
  if (!/[а-я]/.test(w) || w.length <= 4) return w;
  const s = w.replace(ENDING, '');
  return s.length >= 4 ? s : w.slice(0, 4);
};
const SYNONYMS = [
  ['дрон', 'квадрокоптер', 'коптер', 'бпла', 'беспилот', 'drone', 'dji'],
  ['ноутбук', 'ноутбуч', 'лэптоп', 'laptop'],
  ['ибп', 'бесперебойн', 'ups'],
  ['мфу', 'многофункциональн'],
  ['пк', 'компьютер', 'системный блок'],
  ['видеонаблюд', 'видеокамер', 'камер видеонаблюд', 'cctv'],
  ['телевизор', 'тв ', 'tv'],
  ['кондиционер', 'сплит'],
];
// Каждое слово запроса — набор вариантов, хотя бы один из которых должен найтись в тексте.
export function searchTerms(q: string): string[][] {
  return norm(q).split(/[\s,;]+/).filter((w) => w.length >= 2).map((w) => {
    const st = stemWord(w);
    const syn = SYNONYMS.find((g) => g.some((x) => st.startsWith(x.trim()) || (st.length >= 4 && x.trim().startsWith(st))));
    return [...new Set([st, ...(syn || [])])];
  });
}
