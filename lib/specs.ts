// Характеристики товара из текста ТЗ и из названия позиции прайса — чтобы сравнивать «не ниже»,
// когда модель в ТЗ не указана (почти всегда).
export type Params = Partial<{
  cpu: number;      // класс процессора: 1 Celeron/Pentium/N, 3 i3/Ryzen 3/Core 3, 5, 7, 9
  ram: number;      // ГБ
  disk: number;     // ГБ (SSD/HDD)
  diag: number;     // дюймы
  res: number;      // ширина разрешения, px
  hz: number;       // частота обновления
  ppm: number;      // скорость печати, стр/мин
  pages: number;    // ресурс картриджа, стр
  va: number;       // мощность ИБП/стабилизатора, ВА
  ports: number;    // порты коммутатора
  mp: number;       // мегапиксели камеры
  mah: number;      // ёмкость аккумулятора, мА·ч
  android: number;  // версия Android
  a3: 1;            // формат A3
  color: 1;         // цветная печать
}>;

const NAMES: Record<keyof Params, string> = {
  cpu: 'процессор', ram: 'ОЗУ', disk: 'накопитель', diag: 'диагональ', res: 'разрешение', hz: 'частота', ppm: 'скорость печати',
  pages: 'ресурс', va: 'мощность', ports: 'порты', mp: 'мегапиксели', mah: 'аккумулятор', android: 'Android', a3: 'формат A3', color: 'цветная печать',
};
const UNIT: Partial<Record<keyof Params, string>> = { ram: ' ГБ', disk: ' ГБ', diag: '"', hz: ' Гц', ppm: ' стр/мин', pages: ' стр', va: ' ВА', mp: ' Мп', mah: ' мА·ч' };
export const paramLabel = (k: keyof Params, v: number) =>
  k === 'cpu' ? `${NAMES.cpu} ${v === 1 ? 'начальный' : `класса ${v}`}` : k === 'a3' || k === 'color' ? NAMES[k] : k === 'res' ? `${NAMES.res} ${v}px` : `${NAMES[k]} ${v}${UNIT[k] || ''}`;

const num = (s: string) => parseFloat(s.replace(',', '.'));
const gb = (v: string, u: string) => num(v) * (/^t|^т/i.test(u) ? 1024 : 1);

export function extractParams(raw: string): Params {
  const t = ` ${(raw || '').toLowerCase().replace(/ё/g, 'е').replace(/(\d),(\d)(?![\da-zа-я])/g, '$1.$2')} `;
  const p: Params = {};
  let m: RegExpMatchArray | null;

  // Процессор
  if ((m = t.match(/(?<![a-z\d])i([3579])(?:[\s-]\d{3,5}|\b)|core\s*(?:ultra\s*)?([3579])(?![\d.])|ryzen\s*([3579])|(?<![a-z\d])[cu]([3579])-\d{3}|ultra\s*([579])\b|intel\s*([3579])\s+\d{3}/)))
    p.cpu = +(m[1] || m[2] || m[3] || m[4] || m[5] || m[6]);
  else if (/celeron|pentium|athlon|\bn\d{3,4}\b|intel\s*n\d/.test(t)) p.cpu = 1;

  // ОЗУ: «ОЗУ 16 ГБ», «оперативная память не менее 8 Gb», «16G D4», «8GB DDR4»
  // «4GB RAM 128GB ROM»: сначала «N GB RAM», иначе «RAM 128GB» приняли бы за ОЗУ 128 ГБ.
  if ((m = t.match(/(?<![a-z\d.])(\d{1,3})\s*(?:gb|гб|g)\s*(?:ddr|d[345]\b|lpddr|ram|озу|оперативн)/)) ||
      (m = t.match(/(?<![a-z\d.\/-])(\d{1,2})d[45]\b/)) ||
      (m = t.match(/(?:озу|оперативн[а-я]*(?:\s+памят[а-я]*)?|\bram\b)[^\d]{0,30}(\d{1,3})\s*(?:gb|гб|g\b)(?!\s*(?:rom|emmc|ufs|встроен))/)) ||
      (m = t.match(/\bddr[345]x?\s*(\d{1,3})\s*(?:gb|гб)/)) ||
      (m = t.match(/[\/,]\s*(\d{1,2})\s*gb?\s*[\/,]/)))
    { const v = num(m[1]); if (v >= 2 && v <= 128) p.ram = v; }

  // Накопитель: «SSD 512 ГБ», «512G PCIE», «1TB SSD», «накопитель не менее 256 Гб»
  if ((m = t.match(/(?:ssd|nvme|pcie|m\.2|накопител[а-я]*|жестк[а-я]* диск[а-я]*|hdd|встроенн[а-я]* памят[а-я]*)[^\d]{0,30}(?<![a-z\d.])(\d{1,4})\s*(gb|гб|g|tb|тб|t)(?![a-zа-я])/)) ||
      (m = t.match(/(?<![a-z\d.])(\d{1,4})\s*(gb|гб|g|tb|тб|t)b?\s*(?:ssd|nvme|pcie|m\.2|hdd|emmc|rom|ufs|пзу)/)) ||
      (m = t.match(/[\/,]\s*(128|256|512|1024|2048)()\s*(?:pcie|ssd|nvme)/)))
    { const v = gb(m[1], m[2]); if (v >= 32) p.disk = v; }

  // Диагональ: 23.8", 27 дюймов, «/14 FHD», «диагональ не менее 65»
  if ((m = t.match(/(\d{2}(?:\.\d)?)\s*(?:"|''|”|″|дюйм|inch|in\b)/)) || (m = t.match(/диагонал[а-я]*[^\d]{0,25}(\d{2}(?:\.\d)?)/)) ||
      (m = t.match(/(?:^|[\s\/,])(\d{2}(?:\.\d)?)\s*(?:fhd|hd\b|hd\+|wuxga|wqxga|qhd|oled|ips|uhd|4k|2k|\d{3,4}\s*[x×х]\s*\d{3,4})/)))
    { const v = num(m[1]); if (v >= 10 && v <= 110) p.diag = v; }

  // Разрешение
  if ((m = t.match(/(\d{3,4})\s*[x×х*]\s*(\d{3,4})/))) { const w = Math.max(+m[1], +m[2]); if (w >= 640) p.res = w; }
  else if (/\b(4k|uhd|3840)\b/.test(t)) p.res = 3840;
  else if (/\b(qhd|2k|wqhd)\b/.test(t)) p.res = 2560;
  else if (/\b(fhd|full\s*hd|1080p)\b/.test(t)) p.res = 1920;

  if ((m = t.match(/(\d{2,3})\s*(?:hz|гц)/))) { const v = +m[1]; if (v >= 50 && v <= 360) p.hz = v; }

  // Скорость печати и ресурс
  if ((m = t.match(/(\d{1,3})\s*(?:стр|страниц[а-я]*|ppm|pages?)[\s.]*(?:\/|в)\s*мин/)) || (m = t.match(/скорост[а-я]*\s*печати[^\d]{0,30}(\d{1,3})/)) ||
      (m = t.match(/(\d{1,3})\s*ppm/)))
    p.ppm = +m[1];
  if ((m = t.match(/ресурс[а-я]*[^\d]{0,30}(\d[\d\s]{2,6})/)) || (m = t.match(/(\d[\d\s]{2,6})\s*(?:стр|страниц|pages)(?![а-я]*\s*(?:\/|в)\s*мин)/)))
    { const v = +m[1].replace(/\s/g, ''); if (v >= 300 && v <= 200000) p.pages = v; }

  // Мощность ИБП/стабилизатора
  if ((m = t.match(/(?<![a-z\d])(\d{3,5})\s*(?:va|ва)(?![a-zа-я])/)) || (m = t.match(/(\d{1,2}(?:\.\d)?)\s*(?:kva|ква)(?![а-я])/)))
    { const v = num(m[1]) * (/kva|ква/.test(m[0]) ? 1000 : 1); if (v >= 300) p.va = v; }

  if ((m = t.match(/(\d{1,2})\s*(?:-\s*)?(?:порт[а-я]*|port[s]?|x\s*rj-?45)/))) { const v = +m[1]; if (v >= 4 && v <= 52) p.ports = v; }
  if ((m = t.match(/(\d{1,2}(?:\.\d)?)\s*(?:мп|mp|мегапиксел)/))) { const v = num(m[1]); if (v >= 1 && v <= 50) p.mp = v; }
  // Аккумулятор: «8300mAh», «аккумулятор не менее 8000 мАч»
  if ((m = t.match(/(\d[\d\s]{2,6})\s*(?:mah|мач|ма·ч|ма\*ч)/))) { const v = +m[1].replace(/\s/g, ''); if (v >= 500 && v <= 60000) p.mah = v; }
  // Версия Android: «Android 14», «Android не ниже 14»
  if ((m = t.match(/android[^\d]{0,15}(\d{1,2})(?![\d.])/))) { const v = +m[1]; if (v >= 5 && v <= 30) p.android = v; }
  if (/\ba3\b|а3/.test(t)) p.a3 = 1;
  if (/цветн|\bcolou?r\b|полноцвет/.test(t) && !/черно-бел|монохром|mono/.test(t)) p.color = 1;
  return p;
}

// Сравнение: позиция прайса должна быть «не ниже» требований ТЗ.
export function compare(need: Params, have: Params) {
  const ok: string[] = [], fail: string[] = [];
  let known = 0;
  for (const k of Object.keys(need) as (keyof Params)[]) {
    const n = need[k]!, h = have[k];
    if (h == null) { if (k === 'a3' || k === 'color') fail.push(paramLabel(k, n)); continue; }
    known++;
    // Диагональ и разрешение не должны быть сильно больше — иначе предложим 32" вместо 24" и переплатим.
    const good = k === 'diag' ? h >= n - 0.3 && h <= n * 1.25 : h >= n;
    (good ? ok : fail).push(paramLabel(k, n));
  }
  return { ok, fail, known, total: Object.keys(need).length };
}

// Требования ТЗ, которые сверка не проверяет автоматически: показываем их, чтобы проверить глазами.
const MANUAL: [RegExp, string][] = [
  [/чехол|чехл/, 'чехол'], [/\bips\b/, 'матрица IPS'], [/wi-?fi/, 'Wi-Fi'], [/bluetooth|блютуз/, 'Bluetooth'], [/\blte\b|\b4g\b|\b5g\b|sim-?карт/, 'LTE/SIM'],
  [/гаранти/, 'гарантия'], [/клавиатур/, 'клавиатура'], [/стилус/, 'стилус'], [/\bnfc\b/, 'NFC'], [/\bgps\b|глонасс/, 'GPS'],
  [/камер[а-я]*[^.]{0,20}\d/, 'камера'], [/windows|лицензи/, 'ОС / лицензия'], [/сертификат/, 'сертификат'], [/стран[а-я]* (?:происхожден|производ)/, 'страна производства'],
  [/процессор[^.]{0,40}(?:ядер|ггц|ghz|частот)/, 'процессор'], [/яркост|кд\/м|cd\/m|нит/, 'яркость'], [/\bhdmi\b|\busb\b|type-?c|rj-?45/, 'разъёмы'], [/вес[^а-я]|масс[аы]/, 'вес'],
];
export function manualChecks(raw: string): string[] {
  const t = (raw || '').toLowerCase().replace(/ё/g, 'е');
  return MANUAL.filter(([re]) => re.test(t)).map(([, n]) => n);
}
