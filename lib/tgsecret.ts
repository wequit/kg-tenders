import { createHash } from 'node:crypto';
// Секрет, которым Telegram подписывает запросы к нашему webhook (выводится из токена бота).
export const webhookSecret = () => createHash('sha256').update('wh:' + (process.env.TELEGRAM_BOT_TOKEN || '')).digest('hex').slice(0, 48);
