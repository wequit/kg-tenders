// Заглушки, пока страница загружается: серые блоки на месте будущего содержимого.
export function Sk({ w = '100%', h = 14, r = 6, style }: { w?: number | string; h?: number; r?: number; style?: React.CSSProperties }) {
  return <span className="sk" style={{ width: w, height: h, borderRadius: r, ...style }} />;
}

export function SkCards({ n = 6 }: { n?: number }) {
  return (
    <div className="cards">
      {Array.from({ length: n }, (_, i) => (
        <article key={i} className="card" style={{ gap: 10 }}>
          <div style={{ display: 'flex', gap: 6 }}><Sk w={70} h={20} /><Sk w={90} h={20} /><Sk w={50} h={20} style={{ marginLeft: 'auto' }} /></div>
          <Sk h={18} /><Sk w="80%" h={18} /><Sk w="60%" h={12} />
          <Sk h={46} r={8} />
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><Sk w={120} h={22} /><Sk w={80} h={12} /></div>
        </article>
      ))}
    </div>
  );
}

// Вся страница: боковая панель, заголовок, плитки и строки.
export function SkPage({ tiles = 4, rows = 8 }: { tiles?: number; rows?: number }) {
  return (
    <div className="shell">
      <aside className="side">
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}><Sk w={34} h={34} r={10} /><Sk w={90} h={18} /></div>
        <nav>{Array.from({ length: 5 }, (_, i) => <Sk key={i} h={34} r={10} style={{ marginBottom: 4 }} />)}</nav>
      </aside>
      <div className="shell-main">
        <div className="pg">
          <Sk w={240} h={28} />
          <div className="tiles">{Array.from({ length: tiles }, (_, i) => <div key={i} className="tile"><Sk w={80} h={26} /><Sk w="70%" h={12} /></div>)}</div>
          <section className="panel">
            <Sk w={200} h={18} />
            {Array.from({ length: rows }, (_, i) => <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 90px 70px', gap: 12 }}><Sk h={16} /><Sk h={16} /><Sk h={16} /></div>)}
          </section>
        </div>
      </div>
    </div>
  );
}
