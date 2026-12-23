import {
  getBusinessProfile,
  hasDatabaseUrl,
  hasMenuPermission,
  isBusinessSuiteEnabled,
  isDailyWorkerLate,
  latestWorkerRuns,
  listAuthors,
  listCategories,
  listRoles,
  listUsers,
} from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { BusinessProfilePanel } from '@/components/business/settings/BusinessProfilePanel';
import { SchedulerCard } from '@/components/business/settings/SchedulerCard';
import { BusinessScreen } from '@/components/business/shared/BusinessScreen';
import { SettingsClient } from '@/components/SettingsClient';
import { requireUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const user = await requireUser();

  if (!hasMenuPermission(user, 'settings', 'view')) {
    return (
      <AppShell user={user}>
        <div className="cc-page-head">
          <div>
            <h1>Settings</h1>
            <p className="cc-page-sub">Access restricted by your role permissions.</p>
          </div>
        </div>
        <div className="cc-card">
          <p style={{ color: 'var(--cc-text-muted)' }}>
            Your current role (<strong>{user.roleName}</strong>) does not have{' '}
            <span className="mono">settings:view</span> permission. Contact a Super Admin to update
            role permissions.
          </p>
        </div>
      </AppShell>
    );
  }

  // The profile holds the bank accounts: for anyone else it is not even read.
  const showsProfile = user.isSuperAdmin && isBusinessSuiteEnabled();
  const showsScheduler = showsProfile && hasDatabaseUrl();
  const [roles, authors, categories, users, profile, runs, isLate] = await Promise.all([
    listRoles(),
    listAuthors(),
    listCategories(),
    listUsers(),
    showsProfile && hasDatabaseUrl() ? getBusinessProfile() : null,
    showsScheduler ? latestWorkerRuns() : [],
    showsScheduler ? isDailyWorkerLate(new Date()) : false,
  ]);

  return (
    <AppShell user={user}>
      <div className="cc-page-head">
        <div>
          <h1>Settings</h1>
          <p className="cc-page-sub">
            Manage custom roles, menu-based permissions, team accounts, and editorial taxonomy.
          </p>
        </div>
      </div>

      {showsProfile ? (
        <BusinessScreen>
          <BusinessProfilePanel profile={profile} hasDatabase={hasDatabaseUrl()} />
          {showsScheduler ? <SchedulerCard runs={runs} isLate={isLate} /> : null}
        </BusinessScreen>
      ) : null}

      <SettingsClient
        isSuperAdmin={user.isSuperAdmin}
        currentUserId={user.id}
        initialRoles={roles}
        initialAuthors={authors}
        categories={categories}
        initialUsers={users}
      />
    </AppShell>
  );
}
