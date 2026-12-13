import {
  diffResolvedSettings,
  getSettingsWarnings,
  resolvePublicSettings,
} from '@colonyhub/content';
import {
  hasMenuPermission,
  listAllCmsArticles,
  listSettingsAudit,
  listSettingsVersions,
  readPublishedSettings,
  readSettingsDraft,
} from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { SiteSettingsClient } from '@/components/SiteSettingsClient';
import { requireUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

export default async function SiteSettingsPage() {
  const user = await requireUser();

  if (!hasMenuPermission(user, 'site-settings', 'view')) {
    return (
      <AppShell user={user}>
        <div className="cc-page-head">
          <div>
            <h1>Site Settings</h1>
            <p className="cc-page-sub">Access restricted by your role permissions.</p>
          </div>
        </div>
        <div className="cc-card">
          <p style={{ color: 'var(--cc-text-muted)' }}>
            Your current role (<strong>{user.roleName}</strong>) does not have{' '}
            <span className="mono">site-settings:view</span> permission. Ask a Super Admin to grant it.
          </p>
        </div>
      </AppShell>
    );
  }

  const [draft, published, versions, audit, articles] = await Promise.all([
    readSettingsDraft(),
    readPublishedSettings(),
    listSettingsVersions(20),
    listSettingsAudit(30),
    hasMenuPermission(user, 'insights', 'view') ? listAllCmsArticles() : Promise.resolve([]),
  ]);
  const draftResolved = resolvePublicSettings(draft.overrides);

  return (
    <AppShell user={user} reviewArticleCount={articles.filter((a) => a.status === 'review').length}>
      <div className="cc-page-head">
        <div>
          <h1>Site Settings</h1>
          <p className="cc-page-sub">
            SEO titles and descriptions, CTA buttons, WhatsApp, email and social profiles for colonyhub.id.
            Changes go live in English and Indonesian when published, without a redeploy.
          </p>
        </div>
      </div>

      <SiteSettingsClient
        initial={{
          draft,
          published,
          versions,
          audit,
          warnings: getSettingsWarnings(draftResolved),
          pendingChanges: diffResolvedSettings(resolvePublicSettings(published.overrides), draftResolved),
        }}
        canEdit={hasMenuPermission(user, 'site-settings', 'edit')}
        canPublish={hasMenuPermission(user, 'site-settings', 'publish')}
      />
    </AppShell>
  );
}
