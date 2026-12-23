'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { SessionRecord } from '@colonyhub/db';

type Feedback = { tone: 'ok' | 'error'; text: string };

function formatTime(iso: string): string {
  return `${new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(new Date(iso))} WIB`;
}

function devices(count: number): string {
  return count === 1 ? '1 other device was signed out.' : `${count} other devices were signed out.`;
}

async function send(url: string, method: string, body: unknown) {
  try {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      revokedSessions?: number;
    };
    if (res.ok && data.ok) return { ok: true as const, revokedSessions: data.revokedSessions ?? 0 };
    return { ok: false as const, error: data.error || 'Something went wrong. Try again.' };
  } catch {
    return { ok: false as const, error: 'Connection failed. Try again.' };
  }
}

function FeedbackAlert({ feedback }: { feedback: Feedback | null }) {
  return (
    <div role={feedback?.tone === 'error' ? 'alert' : 'status'}>
      {feedback ? <div className={`cc-alert cc-alert--${feedback.tone}`}>{feedback.text}</div> : null}
    </div>
  );
}

function PasswordForm({ email, mustChangePassword }: { email: string; mustChangePassword: boolean }) {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setFeedback(null);
    const result = await send('/api/account/password', 'POST', { currentPassword, newPassword });
    setSaving(false);
    if (!result.ok) {
      setFeedback({ tone: 'error', text: result.error });
      return;
    }
    setCurrentPassword('');
    setNewPassword('');
    setVisible(false);
    setFeedback({
      tone: 'ok',
      text: result.revokedSessions > 0 ? `Password changed. ${devices(result.revokedSessions)}` : 'Password changed.',
    });
    router.refresh();
  };

  const type = visible ? 'text' : 'password';
  return (
    <section className="cc-card cc-account-section" aria-labelledby="account-password">
      <h2 id="account-password" className="cc-card-title">
        {mustChangePassword ? 'Set your own password' : 'Change password'}
      </h2>
      {mustChangePassword ? (
        <p className="cc-ss-muted">
          You signed in with a temporary password. Replace it to open the rest of the Command Center.
        </p>
      ) : null}
      <form onSubmit={handleSubmit} className="cc-account-form">
        {/* Lets a password manager save the new password under the right account. */}
        <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
        <div className="cc-field">
          <label htmlFor="account-current">
            {mustChangePassword ? 'Temporary password' : 'Current password'}
          </label>
          <input
            id="account-current"
            className="cc-input"
            type={type}
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
        </div>
        <div className="cc-field">
          <label htmlFor="account-new">New password</label>
          <input
            id="account-new"
            className="cc-input"
            type={type}
            autoComplete="new-password"
            minLength={12}
            maxLength={128}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            aria-describedby="account-rules"
            required
          />
          <p id="account-rules" className="cc-ss-muted">
            12 to 128 characters, without “colonyhub” and without the part of your email before the @.
            Changing it signs out your other devices.
          </p>
        </div>
        <label className="cc-ss-radio">
          <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
          <span>Show passwords</span>
        </label>
        <FeedbackAlert feedback={feedback} />
        <div>
          <button type="submit" className="cc-btn cc-btn--navy" disabled={saving}>
            {saving ? 'Saving...' : 'Save new password'}
          </button>
        </div>
      </form>
    </section>
  );
}

function DeviceList({ sessions }: { sessions: SessionRecord[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const others = sessions.filter((s) => !s.current).length;

  const signOut = async (body: { sessionId: string } | { others: true }) => {
    setBusy(true);
    setFeedback(null);
    const result = await send('/api/account/sessions', 'DELETE', body);
    setBusy(false);
    setFeedback(
      result.ok
        ? { tone: 'ok', text: devices(result.revokedSessions) }
        : { tone: 'error', text: result.error },
    );
    router.refresh();
  };

  return (
    <section className="cc-card cc-account-section" aria-labelledby="account-devices">
      <div className="cc-card-head" style={{ marginBottom: 0 }}>
        <h2 id="account-devices" className="cc-card-title">
          Signed-in devices
        </h2>
        {others > 0 ? (
          <button
            type="button"
            className="cc-btn cc-btn--ghost cc-btn--sm"
            onClick={() => signOut({ others: true })}
            disabled={busy}
          >
            Sign out other devices
          </button>
        ) : null}
      </div>
      <p className="cc-ss-muted">
        If you do not recognise a device, sign it out and change your password.
      </p>
      <FeedbackAlert feedback={feedback} />
      <ul className="cc-list cc-account-list">
        {sessions.map((s) => {
          const name = s.deviceLabel ?? 'Unknown device';
          return (
            <li key={s.id} className="cc-list-row">
              <div className="cc-list-main">
                <div className="cc-list-title">{name}</div>
                <div className="cc-list-meta">
                  <span>Signed in {formatTime(s.createdAt)}</span>
                  {s.lastSeenAt ? <span>Last active {formatTime(s.lastSeenAt)}</span> : null}
                </div>
              </div>
              {s.current ? (
                <span className="cc-badge cc-badge--published">This device</span>
              ) : (
                <button
                  type="button"
                  className="cc-btn cc-btn--ghost cc-btn--sm"
                  aria-label={`Sign out ${name}, signed in ${formatTime(s.createdAt)}`}
                  onClick={() => signOut({ sessionId: s.id })}
                  disabled={busy}
                >
                  Sign out
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** In Indonesian, like the email itself and the business screens it is about. */
function DigestOption({ enabled, isMailReady }: { enabled: boolean; isMailReady: boolean }) {
  const [checked, setChecked] = useState(enabled);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const change = async (next: boolean) => {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    setChecked(next);
    const result = await send('/api/account/digest', 'PUT', { enabled: next });
    setBusy(false);
    if (!result.ok) setChecked(!next);
    setFeedback(
      result.ok
        ? { tone: 'ok', text: next ? 'Ringkasan pagi aktif.' : 'Ringkasan pagi dimatikan.' }
        : { tone: 'error', text: result.error },
    );
  };

  return (
    <section lang="id" className="cc-card cc-account-section" aria-labelledby="account-digest">
      <h2 id="account-digest" className="cc-card-title">
        Ringkasan pagi
      </h2>
      <label className="cc-ss-radio">
        <input
          type="checkbox"
          checked={checked}
          aria-disabled={busy}
          aria-describedby="account-digest-about"
          onChange={(e) => change(e.target.checked)}
        />
        <span>Kirim ringkasan pagi</span>
      </label>
      <p id="account-digest-about" className="cc-ss-muted">
        Satu email setiap pagi berisi hal yang perlu Anda tangani, tanpa nominal dan kontak klien. Tidak ada email bila
        tidak ada yang perlu ditangani.
        {isMailReady ? '' : ' Layanan email belum terpasang, jadi email baru terkirim setelah pemilik memasangnya.'}
      </p>
      <FeedbackAlert feedback={feedback} />
    </section>
  );
}

export function AccountClient({
  email,
  mustChangePassword,
  sessions,
  digest,
}: {
  email: string;
  mustChangePassword: boolean;
  sessions: SessionRecord[];
  /** Null while the business Command Center is off. */
  digest: { enabled: boolean; isMailReady: boolean } | null;
}) {
  return (
    <div className="cc-account-grid">
      <PasswordForm email={email} mustChangePassword={mustChangePassword} />
      {mustChangePassword ? null : <DeviceList sessions={sessions} />}
      {digest && !mustChangePassword ? <DigestOption {...digest} /> : null}
    </div>
  );
}
