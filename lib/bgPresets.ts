// Готовые фоны под стекло: свои градиенты, работают без Unsplash и без ключа.
export const PRESETS: { id: string; name: string; css: string }[] = [
  { id: 'aurora', name: 'Северное сияние', css: 'radial-gradient(60% 60% at 15% 20%, #6a8dff 0, transparent 62%), radial-gradient(50% 60% at 85% 15%, #b06bff 0, transparent 62%), radial-gradient(60% 60% at 70% 90%, #2fd3c7 0, transparent 62%), linear-gradient(135deg, #1b2a6b, #3b1c6b)' },
  { id: 'sunset', name: 'Закат', css: 'radial-gradient(60% 60% at 20% 15%, #ffb36b 0, transparent 62%), radial-gradient(55% 60% at 85% 25%, #ff6f91 0, transparent 62%), radial-gradient(60% 60% at 50% 95%, #8f5cff 0, transparent 62%), linear-gradient(160deg, #ff9a76, #7b3fa0)' },
  { id: 'ocean', name: 'Океан', css: 'radial-gradient(60% 60% at 10% 10%, #4fc3ff 0, transparent 62%), radial-gradient(55% 60% at 90% 30%, #2a6cff 0, transparent 62%), radial-gradient(60% 60% at 40% 100%, #00d1b2 0, transparent 62%), linear-gradient(150deg, #0b3a7a, #062448)' },
  { id: 'lavender', name: 'Лаванда', css: 'radial-gradient(60% 60% at 15% 15%, #c7b8ff 0, transparent 62%), radial-gradient(55% 60% at 85% 20%, #ffc4e1 0, transparent 62%), radial-gradient(60% 60% at 60% 95%, #a8d8ff 0, transparent 62%), linear-gradient(140deg, #e9e2ff, #fbe7f3)' },
  { id: 'mint', name: 'Мята', css: 'radial-gradient(60% 60% at 12% 20%, #7cf2c4 0, transparent 62%), radial-gradient(55% 60% at 88% 18%, #5cc8ff 0, transparent 62%), radial-gradient(60% 60% at 55% 100%, #c6f56b 0, transparent 62%), linear-gradient(145deg, #1f8a7a, #155e75)' },
  { id: 'graphite', name: 'Графит', css: 'radial-gradient(60% 60% at 18% 18%, #4b5a78 0, transparent 62%), radial-gradient(55% 60% at 85% 25%, #3a3550 0, transparent 62%), radial-gradient(60% 60% at 60% 100%, #24435a 0, transparent 62%), linear-gradient(150deg, #1a1d26, #0e1016)' },
];
export const presetCss = (id: string) => PRESETS.find((p) => p.id === id)?.css || null;
