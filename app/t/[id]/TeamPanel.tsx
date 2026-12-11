'use client';

import { useState } from 'react';
import { STATUSES } from '@/lib/dict';
import { fmtDateLong } from '@/lib/fmt';

type C = { id: number; author: string; text: string; created_at: string };

// Правая панель на странице тендера: статус, кто взял, обсуждение команды.
export default function TeamPanel({ id, me, status: s0, assignee: a0, comments: c0 }: { id: string; me: string; status: string; assignee: string | null; comments: C[] }) {
  const [status, setStatus] = useState(s0);
  const [assignee, setAssignee] = useState(a0);
  const [comments, setComments] = useState(c0);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const mark = (p: { status?: string; assignee?: string | null }) =>
    fetch('/api/mark', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...p }) });

  async function send() {
    if (!text.trim()) return;
    setBusy(true);
    const r = await fetch('/api/comments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, text }) });
    if (r.ok) { setComments([...comments, await r.json()]); setText(''); }
    setBusy(false);
  }

  return (
    <aside className="team-panel">
      <h3>Команда</h3>
      <div className="status-row">
        {Object.entries(STATUSES).map(([k, st]) => (
          <button key={k} className={`st-btn ${status === k ? 'on' : ''}`} style={{ '--c': st.color } as React.CSSProperties}
            onClick={() => { setStatus(k); mark({ status: k }); }}>{st.name}</button>
        ))}
      </div>
      <div className="assign">
        {assignee
          ? <><span className="avatar sm">{assignee.slice(0, 1).toUpperCase()}</span> Взял: <b>{assignee}</b>
              {assignee === me && <button className="link" onClick={() => { setAssignee(null); mark({ assignee: null }); }}>отказаться</button>}</>
          : <button className="btn" onClick={() => { setAssignee(me); mark({ assignee: me }); }}>Взять тендер себе</button>}
      </div>
      <h3>Обсуждение</h3>
      <div className="comments">
        {!comments.length && <p className="muted small">Пока пусто. Напишите, что думаете: подходит ли, у кого есть товар, какая маржа.</p>}
        {comments.map((c) => (
          <div key={c.id} className="comment">
            <div className="c-head"><span className="avatar sm">{c.author.slice(0, 1).toUpperCase()}</span><b>{c.author}</b><span className="muted small">{fmtDateLong(c.created_at)}</span></div>
            <div className="c-text">{c.text}</div>
          </div>
        ))}
      </div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Комментарий…" rows={3}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(); }} />
      <button className="btn primary" disabled={busy || !text.trim()} onClick={send}>Отправить</button>
    </aside>
  );
}
