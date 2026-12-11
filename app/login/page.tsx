import TelegramButton from './TelegramButton';

export const dynamic = 'force-dynamic';

export default async function Login({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const { e } = await searchParams;
  const bot = process.env.TELEGRAM_BOT_USERNAME;
  return (
    <main className="login">
      <div className="card">
        <h1>Taptym</h1>
        <p className="muted">Тендеры Кыргызстана для нашей команды</p>
        {bot ? (
          <TelegramButton bot={bot} />
        ) : (
          <p className="err">Вход через Telegram ещё не настроен (нет TELEGRAM_BOT_USERNAME).</p>
        )}
        {e && <p className="err">Не удалось проверить вход через Telegram. Попробуйте ещё раз.</p>}
      </div>
    </main>
  );
}
