import { redirect } from 'next/navigation';
import { memberUser } from '@/lib/auth';
import { getBg } from '@/lib/bg';
import { PageHead, Panel } from '@/components/ui';
import { Theme } from '@/components/Shell';
import BgGallery from '@/components/BgPicker';
import { sql, ensureSchema } from '@/lib/db';
import { getSettings } from '@/lib/matchrun';
import { fmtMoney } from '@/lib/fmt';

export const dynamic = 'force-dynamic';

// Личные настройки вида: тема и фон. Видны и меняются только у вас.
export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const me = await memberUser();
  if (!me) redirect('/login');
  await ensureSchema();
  const [bg, s, [prefs], { saved }] = await Promise.all([getBg(me.tg_id), getSettings(me.tg_id),
    sql.query('select notify, min_profit::float8 as min_profit from user_prefs where tg_id = $1', [me.tg_id]), searchParams]);
  const tg = Number(me.tg_id) > 0;
  return (
    <div className="pg">
      <PageHead title="Настройки" sub="Тема, фон и уведомления в Telegram. Это личные настройки: другие пользователи их не видят." />
      <Panel title="Тема" actions={<Theme />}>
        <p className="muted small" style={{ margin: 0 }}>Светлая, тёмная или как в системе. Запоминается в этом браузере.</p>
      </Panel>
      <Panel title="Telegram">
        {saved === 'tg' && <div className="note-box">Сохранено.</div>}
        {tg ? (
          <form method="post" action="/api/prefs" style={{ display: 'grid', gap: 10 }}>
            <label className="check" style={{ fontSize: 14 }}>
              <input type="checkbox" name="notify" defaultChecked={prefs?.notify ?? true} /> Присылать в Telegram новые тендеры, подходящие под мои прайсы
            </label>
            <div className="form-grid">
              <label>Прибыль от, сом (пусто — {fmtMoney(s.minProfit)}, как в «Прайсах»)
                <input type="number" name="min_profit" defaultValue={prefs?.min_profit ?? ''} placeholder={String(s.minProfit)} />
              </label>
            </div>
            <div><button className="btn primary">Сохранить</button></div>
          </form>
        ) : <p className="muted small" style={{ margin: 0 }}>Уведомления приходят через бота @taptym_kgbot — войдите на сайт через Telegram, чтобы их получать.</p>}
      </Panel>
      <Panel title="Фон">
        <BgGallery bg={bg} />
      </Panel>
    </div>
  );
}
