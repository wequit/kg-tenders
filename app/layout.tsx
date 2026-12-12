import './globals.css';

export const metadata = { title: 'Taptym — тендеры КР' };

// Тема ставится до отрисовки, чтобы страница не мигала белым.
const THEME = `try{var t=localStorage.getItem('taptym.theme')||'system';if(t==='system')t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME }} /></head>
      <body>{children}</body>
    </html>
  );
}
