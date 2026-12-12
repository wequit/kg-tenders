import { fmtMoney } from '@/lib/fmt';
import type { History as H, Deal, Stats } from '@/lib/history';

const pct = (v: number) => `${Math.round(v * 100)}%`;
const short = (s: string) => s.replace(/Общество с ограниченной ответственностью/i, 'ОсОО').replace(/Индивидуальный предприниматель/i, 'ИП').replace(/["«»]/g, '').trim();

// История итогов: что выигрывали у этого заказчика и в похожих лотах, со скидкой от лимита.
export default function History({ h, lots }: { h: H; lots: { name?: string; amount?: number | null }[] }) {
  if (!h.size) return <p className="muted small">Итоги прошлых тендеров ещё собираются — появятся после следующего сбора.</p>;
  return (
    <>
      {h.lots.filter((l) => l.deals.length).map((l) => (
        <details key={l.lot} className="hist-lot">
          <summary>
            <b>{lots.length > 1 ? `Лот ${l.lot + 1}: ` : ''}похожие договоры</b>
            {l.stats ? <Sum s={l.stats} /> : <span className="muted small">мало данных ({l.deals.length})</span>}
            {l.bid != null && <span>подсказка цены <b>{fmtMoney(l.bid)}</b></span>}
          </summary>
          <p className="muted small" style={{ margin: '6px 0' }}>Искали по словам: {l.terms.join(', ')}</p>
          <Table deals={l.deals.slice(0, 12)} org />
        </details>
      ))}
      {h.lots.every((l) => !l.deals.length) && <p className="muted small">Похожих завершённых лотов пока не нашлось.</p>}
      <h3 className="sub-h">Этот заказчик</h3>
      {h.org && h.org.deals.length ? (
        <details className="hist-lot">
          <summary><b>{h.org.total} договоров</b>{h.org.stats && <Sum s={h.org.stats} />}</summary>
          <Table deals={h.org.deals.slice(0, 15)} />
        </details>
      ) : <p className="muted small">Прошлых договоров этого заказчика в базе пока нет.</p>}
    </>
  );
}

function Sum({ s }: { s: Stats }) {
  return (
    <span className="hist-sum" style={{ margin: 0 }}>
      <span>скидка от лимита обычно <b>{pct(s.median)}</b> <span className="muted small">({pct(s.p25)}–{pct(s.p75)}, {s.n} дог.)</span></span>
      {s.winners[0] && s.winners[0].n > 1 && <span className="muted small">чаще выигрывал: {short(s.winners[0].name)} ({s.winners[0].n})</span>}
    </span>
  );
}

function Table({ deals, org }: { deals: Deal[]; org?: boolean }) {
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="hist-tbl">
        <thead><tr><th>Лот</th>{org && <th>Заказчик</th>}<th>Победитель</th><th className="n">Лимит</th><th className="n">Договор</th><th className="n">Скидка</th><th>Дата</th></tr></thead>
        <tbody>
          {deals.map((d, i) => (
            <tr key={i}>
              <td>{d.lot_name.slice(0, 90)}</td>{org && <td className="muted">{d.org ? short(d.org).slice(0, 50) : '—'}</td>}
              <td>{short(d.winner).slice(0, 50)}</td><td className="n">{fmtMoney(d.limit)}</td><td className="n">{fmtMoney(d.contract)}</td>
              <td className="n">{pct(d.disc)}</td><td className="muted" style={{ whiteSpace: 'nowrap' }}>{d.signed?.split('-').reverse().join('.') || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
