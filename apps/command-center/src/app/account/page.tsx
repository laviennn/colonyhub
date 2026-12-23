import { hasDatabaseUrl, isBusinessSuiteEnabled, isDigestEnabled, listSessions } from '@colonyhub/db';
import { AccountClient } from '@/components/AccountClient';
import { AppShell } from '@/components/AppShell';
import { getMailer } from '@/lib/mailer';
import { getSessionToken, requireUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

export default async function AccountPage() {
  const user = await requireUser({ allowPasswordChange: true });
  const sessions = user.mustChangePassword
    ? []
    : await listSessions(user.id, (await getSessionToken()) ?? '');
  const hasDigest = isBusinessSuiteEnabled() && hasDatabaseUrl();

  return (
    <AppShell user={user}>
      <div className="cc-page-head">
        <div>
          <h1>Account</h1>
          <p className="cc-page-sub">
            Signed in as <strong>{user.displayName}</strong> ({user.email}), role {user.roleName}
          </p>
        </div>
      </div>

      <AccountClient
        email={user.email}
        mustChangePassword={user.mustChangePassword}
        sessions={sessions}
        digest={hasDigest ? { enabled: await isDigestEnabled(user.id), isMailReady: getMailer() !== null } : null}
      />
    </AppShell>
  );
}
