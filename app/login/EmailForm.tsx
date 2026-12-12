'use client';

import { useState } from 'react';

// Вход или регистрация по почте и паролю.
export default function EmailForm({ initialMode }: { initialMode: 'login' | 'register' }) {
  const [mode, setMode] = useState(initialMode);
  return (
    <form method="post" action="/api/auth/email" className="email-form">
      <div className="auth-tabs" role="tablist">
        <button type="button" className={mode === 'login' ? 'on' : ''} onClick={() => setMode('login')}>Вход</button>
        <button type="button" className={mode === 'register' ? 'on' : ''} onClick={() => setMode('register')}>Регистрация</button>
      </div>
      <input type="hidden" name="mode" value={mode} />
      {mode === 'register' && <input name="name" placeholder="Имя" autoComplete="name" required maxLength={60} />}
      <input name="email" type="email" placeholder="Почта" autoComplete="email" required />
      <input name="password" type="password" placeholder={mode === 'register' ? 'Пароль, от 8 символов' : 'Пароль'} minLength={8}
        autoComplete={mode === 'register' ? 'new-password' : 'current-password'} required />
      <button className="auth-btn primary">{mode === 'register' ? 'Зарегистрироваться' : 'Войти'}</button>
    </form>
  );
}
