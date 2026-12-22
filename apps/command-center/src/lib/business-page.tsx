import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import {
  hasDatabaseUrl,
  hasMenuPermission,
  isBusinessSuiteEnabled,
  type MenuAction,
  type MenuKey,
  type UserRecord,
} from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import type { Access } from '@/lib/business-route';
import { requireUser } from '@/lib/session';

export type BusinessPageContext = {
  user: UserRecord;
  can: (menu: MenuKey, action: MenuAction) => boolean;
};

/**
 * The only way to build a business page, print pages included; route-coverage.test.ts fails on any
 * other export. `render` returns the whole page, so it brings its own AppShell.
 */
export function businessPage<P>(
  access: Access,
  render: (props: P, context: BusinessPageContext) => Promise<ReactNode>,
): (props: P) => Promise<ReactNode> {
  return async function BusinessPage(props) {
    // Without this, a build with the switch off would store the 404 as a static page.
    await connection();
    if (!isBusinessSuiteEnabled()) notFound();
    const user = await requireUser();
    const can: BusinessPageContext['can'] = (menu, action) => hasMenuPermission(user, menu, action);

    if (!can(access.menu, access.action)) {
      return (
        <Notice user={user} title="Akses ditolak">
          Peran Anda (<strong>{user.roleName}</strong>) belum punya izin{' '}
          <span className="mono">
            {access.menu}:{access.action}
          </span>
          . Minta superadmin untuk membukanya di Settings.
        </Notice>
      );
    }
    if (!hasDatabaseUrl()) {
      return (
        <Notice user={user} title="Butuh database">
          Bagian ini menyimpan datanya di PostgreSQL. Isi <span className="mono">DATABASE_URL</span>, lalu jalankan
          ulang Command Center.
        </Notice>
      );
    }
    return render(props, { user, can });
  };
}

function Notice({ user, title, children }: { user: UserRecord; title: string; children: ReactNode }) {
  return (
    <AppShell user={user}>
      <div className="cc-page-head">
        <h1>{title}</h1>
      </div>
      <div className="cc-card">
        <p style={{ color: 'var(--cc-text-muted)' }}>{children}</p>
      </div>
    </AppShell>
  );
}
