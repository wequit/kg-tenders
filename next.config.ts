import type { NextConfig } from 'next';

const config: NextConfig = {
  experimental: {
    // Уже открытые разделы при возврате показываются из кеша браузера мгновенно (данные обновятся через 5 минут или после действия).
    staleTimes: { dynamic: 300, static: 600 },
  },
};

export default config;
