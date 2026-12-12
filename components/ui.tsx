import Link from 'next/link';
import { Sk } from './Skeleton';

// Общие элементы интерфейса. Вид задаётся токенами в globals.css (раздел «Дизайн-система»):
// поменяли цвет или отступ там — поменялось везде, в светлой и тёмной теме.

export type Tone = 'neutral' | 'accent' | 'ok' | 'info' | 'warn' | 'hot';

// Метка: статус, флаг риска, прибыль.
export function Pill({ tone = 'neutral', children, title, strong, dashed }: { tone?: Tone; children: React.ReactNode; title?: string; strong?: boolean; dashed?: boolean }) {
  return <span className={`pill t-${tone}${strong ? ' strong' : ''}${dashed ? ' dashed' : ''}`} title={title}>{children}</span>;
}

// Плитка с цифрой: на главной, в аналитике, в «Моё». hero — главная, с акцентным фоном.
export function Stat({ value, label, href, onClick, hero, tone }: {
  value: React.ReactNode | null; label: React.ReactNode; href?: string; onClick?: () => void; hero?: boolean; tone?: Tone;
}) {
  const cls = `stat${hero ? ' hero' : ''}${href || onClick ? ' clickable' : ''}${tone ? ` t-${tone}` : ''}`;
  const body = <><b>{value ?? <Sk w={70} h={26} />}</b><span>{label}</span></>;
  if (href) return <Link className={cls} href={href}>{body}</Link>;
  return <div className={cls} onClick={onClick} role={onClick ? 'button' : undefined}>{body}</div>;
}

// Блок-панель с заголовком и действиями справа.
export function Panel({ title, actions, children, className = '' }: { title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`panel ${className}`}>
      {(title || actions) && <div className="panel-head">{title && <h2>{title}</h2>}{actions}</div>}
      {children}
    </section>
  );
}

// Пустое состояние.
export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="empty">{children}</div>;
}

// Заголовок страницы: название, пояснение под ним и действия справа.
export function PageHead({ title, sub, children }: { title: React.ReactNode; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="page-head">
      <div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
      {children}
    </div>
  );
}

// Плитка-показатель. href — плитка ссылкой.
export function Tile({ value, label, hint, href }: { value: React.ReactNode; label: React.ReactNode; hint?: React.ReactNode; href?: string }) {
  const body = <><b>{value}</b><span>{label}</span>{hint && <small>{hint}</small>}</>;
  return href ? <Link className="tile" href={href}>{body}</Link> : <div className="tile">{body}</div>;
}
