export default async function Login({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const { e } = await searchParams;
  return (
    <main className="login">
      <form method="post" action="/api/login">
        <h1>Тендеры КР</h1>
        <label>Ваше имя<input name="name" required autoComplete="name" /></label>
        <label>Пароль команды<input name="password" type="password" required /></label>
        {e && <p className="err">Неверный пароль</p>}
        <button>Войти</button>
      </form>
    </main>
  );
}
