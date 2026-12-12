import type { NextConfig } from 'next';

const config: NextConfig = {
  experimental: {
    // Уже открытые разделы при возврате показываются из кеша браузера мгновенно (данные обновятся через минуту).
    staleTimes: { dynamic: 60, static: 300 },
  },
};

export default config;
