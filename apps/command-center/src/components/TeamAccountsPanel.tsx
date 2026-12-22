'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { RoleRecord, UserRecord } from '@colonyhub/db';

type Issued = { email: string; password: string; reason: string };
type ApiResult = {
  ok?: boolean;
  error?: string;
  user?: UserRecord;
  temporaryPassword?: string | null;
  revokedSessions?: number;
};

async function send(url: string, method: string, body?: unknown): Promise<ApiResult> {
  try {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as ApiResult;
    if (res.ok && data.ok) return data;
    return { ok: false, error: data.error || 'Something went wrong. Try again.' };
  } catch {
    return { ok: false, error: 'Connection failed. Try again.' };
  }
}

function TemporaryPassword({ issued, onDone }: { issued: Issued; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => {
    setCopy('idle');
    ref.current?.focus();
  }, [issued]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(issued.password);
      setCopy('copied');
    } catch {
      setCopy('failed');
    }
  };

  return (
    <div ref={ref} tabIndex={-1} role="group" aria-labelledby="temporary-password" className="cc-account-issued">
      <h3 id="temporary-password" className="cc-account-issued-title">
        Temporary password for {issued.email}
      </h3>
      <p className="cc-ss-muted">
        {issued.reason} This password is shown once and cannot be looked up later. Send it privately.
        The next sign-in asks for a new one.
      </p>
      <code className="cc-account-password">{issued.password}</code>
      <div className="cc-ss-actions">
        <button type="button" className="cc-btn cc-btn--navy cc-btn--sm" onClick={handleCopy}>
          Copy password
        </button>
        <button type="button" className="cc-btn cc-btn--ghost cc-btn--sm" onClick={onDone}>
          Done
        </button>
        <span role="status" className="cc-ss-muted">
          {copy === 'copied' ? 'Copied.' : copy === 'failed' ? 'Copy failed. Select the password instead.' : ''}
        </span>
      </div>
    </div>
  );
}

function CreateAccountForm({
  roles,
  onCreated,
  onCancel,
}: {
  roles: RoleRecord[];
  onCreated: (user: UserRecord, password: string) => void;
  onCancel: () => void;
}) {
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    const result = await send('/api/users', 'POST', { displayName, email, roleId });
    setSaving(false);
    if (result.ok && result.user && result.temporaryPassword) {
      onCreated(result.user, result.temporaryPassword);
    } else {
      setError(result.error ?? 'Something went wrong. Try again.');
    }
  };

  return (
    <form onSubmit={handleSubmit} className="cc-account-create">
      <div className="cc-account-create-fields">
        <div className="cc-field">
          <label htmlFor="new-account-name">Name</label>
          <input
            id="new-account-name"
            className="cc-input"
            autoComplete="off"
            maxLength={120}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            autoFocus
            required
          />
        </div>
        <div className="cc-field">
          <label htmlFor="new-account-email">Email</label>
          <input
            id="new-account-email"
            className="cc-input"
            type="email"
            autoComplete="off"
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>
        <div className="cc-field">
          <label htmlFor="new-account-role">Role</label>
          <select
            id="new-account-role"
            className="cc-select"
            value={roleId}
            onChange={(e) => setRoleId(e.target.value)}
            required
          >
            <option value="">Choose a role</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      {error ? (
        <div className="cc-alert cc-alert--error" role="alert">
          {error}
        </div>
      ) : null}
      <div className="cc-ss-actions">
        <button type="submit" className="cc-btn cc-btn--navy cc-btn--sm" disabled={saving}>
          {saving ? 'Creating...' : 'Create account'}
        </button>
        <button type="button" className="cc-btn cc-btn--ghost cc-btn--sm" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function TeamAccountsPanel({
  isSuperAdmin,
  currentUserId,
  roles,
  initialUsers,
}: {
  isSuperAdmin: boolean;
  currentUserId: string;
  roles: RoleRecord[];
  initialUsers: UserRecord[];
}) {
  const [users, setUsers] = useState(initialUsers);
  const [creating, setCreating] = useState(false);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const newAccountRef = useRef<HTMLButtonElement>(null);
  // The button is only back in the page after the next render.
  const focusNewAccount = () => requestAnimationFrame(() => newAccountRef.current?.focus());

  const replaceUser = (user: UserRecord) =>
    setUsers((prev) => prev.map((u) => (u.id === user.id ? user : u)));

  const run = async (user: UserRecord, url: string, method: string, body?: unknown) => {
    setBusyId(user.id);
    setFeedback(null);
    const result = await send(url, method, body);
    setBusyId(null);
    if (!result.ok) setFeedback({ tone: 'error', text: result.error ?? 'Something went wrong. Try again.' });
    return result.ok ? result : null;
  };

  const assignRole = async (user: UserRecord, roleId: string) => {
    const result = await run(user, `/api/users/${user.id}/role`, 'PATCH', { roleId });
    if (!result?.user) return;
    replaceUser(result.user);
    setFeedback({ tone: 'ok', text: `${user.displayName} now has the role ${result.user.roleName}.` });
  };

  const resetPassword = async (user: UserRecord) => {
    if (
      !window.confirm(
        `Reset the password of ${user.displayName}? The current password stops working and every device is signed out.`,
      )
    ) {
      return;
    }
    const result = await run(user, `/api/users/${user.id}/reset-password`, 'POST');
    if (!result?.temporaryPassword) return;
    replaceUser({ ...user, mustChangePassword: true });
    setIssued({ email: user.email, password: result.temporaryPassword, reason: 'The password was reset.' });
  };

  const signOutEverywhere = async (user: UserRecord) => {
    const result = await run(user, `/api/users/${user.id}/sessions`, 'DELETE');
    if (!result) return;
    const count = result.revokedSessions ?? 0;
    setFeedback({
      tone: 'ok',
      text:
        count === 0
          ? `${user.displayName} was not signed in anywhere.`
          : `${user.displayName} was signed out on ${count} ${count === 1 ? 'device' : 'devices'}.`,
    });
  };

  const setStatus = async (user: UserRecord, status: 'active' | 'disabled') => {
    if (
      status === 'disabled' &&
      !window.confirm(
        `Disable ${user.displayName}? They are signed out everywhere and cannot sign in until you enable the account again.`,
      )
    ) {
      return;
    }
    const result = await run(user, `/api/users/${user.id}/status`, 'PATCH', { status });
    if (!result?.user) return;
    replaceUser(result.user);
    if (result.temporaryPassword) {
      setIssued({ email: user.email, password: result.temporaryPassword, reason: 'The account is active again.' });
    } else {
      setIssued((prev) => (prev?.email === user.email ? null : prev));
      setFeedback({ tone: 'ok', text: `${user.displayName} is ${status}.` });
    }
  };

  return (
    <section className="cc-card cc-account-section" aria-labelledby="team-accounts">
      <div className="cc-card-head" style={{ marginBottom: 0 }}>
        <div>
          <h2 id="team-accounts" className="cc-card-title">
            Accounts
          </h2>
          <p className="cc-ss-muted">Who can sign in to the Command Center, and with which role.</p>
        </div>
        {isSuperAdmin && !creating ? (
          <button
            ref={newAccountRef}
            type="button"
            className="cc-btn cc-btn--lime cc-btn--sm"
            onClick={() => {
              setCreating(true);
              setFeedback(null);
            }}
          >
            + New account
          </button>
        ) : null}
      </div>

      {creating ? (
        <CreateAccountForm
          roles={roles}
          onCancel={() => {
            setCreating(false);
            focusNewAccount();
          }}
          onCreated={(user, password) => {
            setUsers((prev) => [...prev, user]);
            setCreating(false);
            setIssued({ email: user.email, password, reason: 'The account is ready.' });
          }}
        />
      ) : null}
      {issued ? (
        <TemporaryPassword
          issued={issued}
          onDone={() => {
            setIssued(null);
            focusNewAccount();
          }}
        />
      ) : null}
      <div role={feedback?.tone === 'error' ? 'alert' : 'status'}>
        {feedback ? <div className={`cc-alert cc-alert--${feedback.tone}`}>{feedback.text}</div> : null}
      </div>

      <ul className="cc-list cc-account-list">
        {users.map((u) => {
          const isSelf = u.id === currentUserId;
          const busy = busyId === u.id;
          return (
            <li key={u.id} className="cc-list-row cc-account-row">
              <div className="cc-list-main">
                <div className="cc-list-title">{u.displayName}</div>
                <div className="cc-list-meta">
                  <span className="cc-account-email">{u.email}</span>
                  {isSelf ? <span className="cc-badge">You</span> : null}
                  {u.status === 'disabled' ? (
                    <span className="cc-badge cc-badge--archived">Disabled</span>
                  ) : u.mustChangePassword ? (
                    <span className="cc-badge">Temporary password</span>
                  ) : null}
                </div>
              </div>
              {isSuperAdmin ? (
                <div className="cc-account-controls">
                  <select
                    aria-label={`Role for ${u.displayName}`}
                    className="cc-select cc-account-role"
                    value={u.roleId}
                    onChange={(e) => assignRole(u, e.target.value)}
                    disabled={busy}
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                  {isSelf ? (
                    <Link href="/account" className="cc-btn cc-btn--ghost cc-btn--sm">
                      Password and devices
                    </Link>
                  ) : u.status === 'disabled' ? (
                    <button
                      type="button"
                      className="cc-btn cc-btn--ghost cc-btn--sm"
                      aria-label={`Enable ${u.displayName}`}
                      onClick={() => setStatus(u, 'active')}
                      disabled={busy}
                    >
                      Enable
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="cc-btn cc-btn--ghost cc-btn--sm"
                        aria-label={`Reset password of ${u.displayName}`}
                        onClick={() => resetPassword(u)}
                        disabled={busy}
                      >
                        Reset password
                      </button>
                      <button
                        type="button"
                        className="cc-btn cc-btn--ghost cc-btn--sm"
                        aria-label={`Sign out ${u.displayName} everywhere`}
                        onClick={() => signOutEverywhere(u)}
                        disabled={busy}
                      >
                        Sign out everywhere
                      </button>
                      <button
                        type="button"
                        className="cc-btn cc-btn--ghost cc-btn--sm"
                        aria-label={`Disable ${u.displayName}`}
                        onClick={() => setStatus(u, 'disabled')}
                        disabled={busy}
                      >
                        Disable
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <span className="cc-badge cc-badge--published">{u.roleName}</span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
