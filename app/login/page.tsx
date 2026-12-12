import TelegramButton from './TelegramButton';
import EmailForm from './EmailForm';
import { Theme } from '@/components/Shell';

export const dynamic = 'force-dynamic';

const ERR: Record<string, string> = {
  '1': 'Не удалось проверить вход через Telegram. Попробуйте ещё раз.',
  email: 'Проверьте адрес почты.',
  short: 'Пароль — не меньше 8 символов.',
  exists: 'Эта почта уже зарегистрирована. Войдите с паролем.',
  wrong: 'Неверная почта или пароль.',
  google: 'Не удалось войти через Google. Попробуйте ещё раз.',
  google_off: 'Вход через Google ещё не настроен.',
};

export default async function Login({ searchParams }: { searchParams: Promise<{ e?: string; m?: string }> }) {
  const { e, m } = await searchParams;
  const bot = process.env.TELEGRAM_BOT_USERNAME;
  const google = !!process.env.GOOGLE_CLIENT_ID;
  return (
    <main className="auth">
      <div className="auth-theme"><Theme /></div>
      <section className="auth-card">
        <h1>Вход в Taptym</h1>
        {e && <p className="auth-err">{ERR[e] || ERR['1']}</p>}
        <EmailForm initialMode={m === 'register' ? 'register' : 'login'} />
        {(bot || google) && (
          <>
            <div className="or"><span>или войти через</span></div>
            <div className="auth-social">
              {bot && <TelegramButton />}
              {google && (
                <a className="auth-icon google" href="/api/auth/google" title="Войти через Google" aria-label="Войти через Google">
                  <svg width="22" height="22" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" /><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" /><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" /><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" /></svg>
                </a>
              )}
            </div>
          </>
        )}
        <form method="post" action="/api/auth/guest" className="auth-guest">
          <button className="link">Смотреть как гость →</button>
        </form>
      </section>
      <footer className="auth-foot muted small">
        <a href="/privacy">Конфиденциальность</a> · <a href="/terms">Условия</a>
      </footer>
    </main>
  );
}
