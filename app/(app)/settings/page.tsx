import { redirect } from 'next/navigation';
import { memberUser } from '@/lib/auth';
import { getBg } from '@/lib/bg';
import { PageHead, Panel } from '@/components/ui';
import { Theme } from '@/components/Shell';
import BgGallery from '@/components/BgPicker';

export const dynamic = 'force-dynamic';

// Личные настройки вида: тема и фон. Видны и меняются только у вас.
export default async function SettingsPage() {
  const me = await memberUser();
  if (!me) redirect('/login');
  const bg = await getBg(me.tg_id);
  return (
    <div className="pg">
      <PageHead title="Настройки" sub="Тема и фон сайта. Это личные настройки: другие пользователи их не видят." />
      <Panel title="Тема" actions={<Theme />}>
        <p className="muted small" style={{ margin: 0 }}>Светлая, тёмная или как в системе. Запоминается в этом браузере.</p>
      </Panel>
      <Panel title="Фон">
        <BgGallery bg={bg} />
      </Panel>
    </div>
  );
}
