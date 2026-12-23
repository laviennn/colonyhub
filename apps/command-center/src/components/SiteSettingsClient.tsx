'use client';

import { useMemo, useRef, useState } from 'react';
import {
  CTA_SLOT_DEFS,
  DEFAULT_PUBLIC_SETTINGS,
  PUBLIC_PAGE_DEFS,
  SETTINGS_LIMITS,
  applySettingsPatch,
  canonicalUrl,
  publicSettingsPatchSchema,
  resolveCtaHref,
  resolvePublicSettings,
  type CtaDestination,
  type CtaSlotKey,
  type Locale,
  type PublicPageKey,
  type PublicSettingsOverrides,
  type PublicSettingsPatch,
  type SettingsDiffEntry,
  type SettingsWarning,
} from '@colonyhub/content';
import type {
  PublicSettingsDraft,
  PublishedPublicSettings,
  PublicSettingsVersionRecord,
  SettingsAuditRecord,
} from '@colonyhub/db';

export type SiteSettingsSnapshot = {
  draft: PublicSettingsDraft;
  published: PublishedPublicSettings;
  versions: PublicSettingsVersionRecord[];
  audit: SettingsAuditRecord[];
  warnings: SettingsWarning[];
  pendingChanges: SettingsDiffEntry[];
};

type Tab = 'seo' | 'cta' | 'contact' | 'history';
type Edits = Record<string, string | null>;
type Feedback = { kind: 'ok' | 'error' | 'info'; text: string } | null;

const TABS: { key: Tab; label: string }[] = [
  { key: 'seo', label: 'SEO' },
  { key: 'cta', label: 'CTA' },
  { key: 'contact', label: 'Contact & social' },
  { key: 'history', label: 'History' },
];

const DESTINATION_LABEL: Record<CtaDestination, string> = {
  contact: 'Contact page (this language)',
  whatsapp: 'Official WhatsApp',
  email: 'Official email',
};

const LEAD_ROUTING_FIELDS = ['contact.whatsappDigits', 'contact.email'];

function getAt(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>(
    (acc, key) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[key] : undefined),
    obj,
  );
}

function buildPatch(edits: Edits): PublicSettingsPatch {
  const root: Record<string, unknown> = {};
  for (const [path, raw] of Object.entries(edits)) {
    const keys = path.split('.');
    let node = root;
    keys.slice(0, -1).forEach((k) => {
      node[k] = (node[k] as Record<string, unknown>) ?? {};
      node = node[k] as Record<string, unknown>;
    });
    const last = keys[keys.length - 1]!;
    node[last] = raw === null ? null : path.endsWith('.enabled') ? raw === 'true' : raw;
  }
  return root as PublicSettingsPatch;
}

function fieldLabel(field: string): string {
  if (field === 'webhook') return 'Alert webhook';
  if (field === 'log_only') return 'Server log alert';
  if (field === 'invalid_config') return 'Alert webhook config';
  const parts = field.split('.');
  if (parts[0] === 'seo') {
    const page = PUBLIC_PAGE_DEFS.find((p) => p.key === parts[2])?.label ?? parts[2];
    const name = { title: 'Title', description: 'Description', ogTitle: 'Share title', ogDescription: 'Share description' }[parts[3] ?? ''] ?? parts[3];
    return `SEO · ${parts[1]?.toUpperCase()} · ${page} · ${name}`;
  }
  if (parts[0] === 'cta') {
    const slot = CTA_SLOT_DEFS.find((s) => s.key === parts[1])?.label ?? parts[1];
    if (parts[2] === 'destination') return `CTA · ${slot} · Destination`;
    return `CTA · ${slot} · ${parts[2] === 'href' ? 'Link' : parts[2] === 'label' ? 'Label' : 'Message'} · ${parts[3]?.toUpperCase()}`;
  }
  if (parts[0] === 'contact') {
    return { whatsappDigits: 'WhatsApp number', whatsappE164: 'WhatsApp (E.164)', whatsappDisplay: 'WhatsApp (shown)', email: 'Email' }[parts[1] ?? ''] ?? field;
  }
  if (parts[0] === 'social') return `Social · ${parts[1]} · ${parts[2] === 'enabled' ? 'Shown' : 'Profile URL'}`;
  return field;
}

function formatDate(iso: string | null): string {
  if (!iso) return '-';
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' }).format(new Date(iso));
}

function newOperationId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function SiteSettingsClient({
  initial,
  canEdit,
  canPublish,
}: {
  initial: SiteSettingsSnapshot;
  canEdit: boolean;
  canPublish: boolean;
}) {
  const [snap, setSnap] = useState<SiteSettingsSnapshot>(initial);
  const [edits, setEdits] = useState<Edits>({});
  const [tab, setTab] = useState<Tab>('seo');
  const [seoPage, setSeoPage] = useState<PublicPageKey>('home');
  const [locale, setLocale] = useState<Locale>('en');
  const [slot, setSlot] = useState<CtaSlotKey>('header');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [serverIssues, setServerIssues] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [reviewOpen, setReviewOpen] = useState(false);
  const [confirmRouting, setConfirmRouting] = useState(false);
  const publishOpRef = useRef<string | null>(null);
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({
    seo: null,
    cta: null,
    contact: null,
    history: null,
  });

  function onTabKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    let nextIndex: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % TABS.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + TABS.length) % TABS.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = TABS.length - 1;
    }
    if (nextIndex === null) return;
    e.preventDefault();
    const nextTab = TABS[nextIndex]!.key;
    setTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  }

  const dirty = Object.keys(edits).length > 0;
  const overrides = snap.draft.overrides;

  // Client-side validation with the same schema the server enforces.
  const parsed = useMemo(() => publicSettingsPatchSchema.safeParse(buildPatch(edits)), [edits]);
  const clientIssues = useMemo(() => {
    const map: Record<string, string> = {};
    if (!parsed.success) for (const i of parsed.error.issues) map[i.path.join('.')] = i.message;
    return map;
  }, [parsed]);
  const issues = { ...serverIssues, ...clientIssues };

  // Preview applies every edit that is valid on its own, so one bad field does not hide the rest.
  const preview = useMemo(() => {
    let merged: PublicSettingsOverrides = overrides;
    for (const [path, value] of Object.entries(edits)) {
      const single = publicSettingsPatchSchema.safeParse(buildPatch({ [path]: value }));
      if (!single.success) continue;
      try {
        merged = applySettingsPatch(merged, single.data as PublicSettingsPatch);
      } catch {
        // Skip an edit that cannot be merged; it is reported by validation.
      }
    }
    return resolvePublicSettings(merged);
  }, [overrides, edits]);

  const publishedVersion = snap.published.version;

  function valueOf(path: string): string {
    if (path in edits) return edits[path] ?? '';
    const v = getAt(overrides, path);
    return v === undefined || v === null ? '' : String(v);
  }

  function isOverridden(path: string): boolean {
    if (path in edits) return edits[path] !== null;
    return getAt(overrides, path) !== undefined;
  }

  function setField(path: string, value: string) {
    setServerIssues((s) => {
      if (!(path in s)) return s;
      const rest = { ...s };
      delete rest[path];
      return rest;
    });
    setEdits((e) => ({ ...e, [path]: value }));
  }

  function resetField(path: string) {
    setEdits((e) => {
      const next = { ...e };
      if (getAt(overrides, path) !== undefined) next[path] = null;
      else delete next[path];
      return next;
    });
  }

  function chooseDestination(d: CtaDestination) {
    const path = `cta.${slot}.destination`;
    if (d === CTA_SLOT_DEFS.find((s) => s.key === slot)!.defaultDestination) resetField(path);
    else setField(path, d);
  }

  function toggleInstagram(show: boolean) {
    // Shown is the default: turning it back on removes the override instead of storing "true".
    if (show) resetField('social.instagram.enabled');
    else setField('social.instagram.enabled', 'false');
  }

  function discardEdits() {
    setEdits({});
    setServerIssues({});
    setTouched({});
    setFeedback(null);
  }

  async function call(method: 'PATCH' | 'POST', body: unknown) {
    const res = await fetch('/api/site-settings', {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as Partial<SiteSettingsSnapshot> & {
      ok?: boolean;
      error?: string;
      conflict?: boolean;
      issues?: { path: string; message: string }[];
      confirmRequired?: SettingsDiffEntry[];
      version?: PublicSettingsVersionRecord;
      replayed?: boolean;
    };
    if (data.draft && data.published) {
      setSnap({
        draft: data.draft,
        published: data.published,
        versions: data.versions ?? [],
        audit: data.audit ?? [],
        warnings: data.warnings ?? [],
        pendingChanges: data.pendingChanges ?? [],
      });
    }
    return { res, data };
  }

  async function saveDraft() {
    if (!canEdit || busy || !dirty) return;
    setTouched(Object.fromEntries(Object.keys(edits).map((k) => [k, true])));
    if (!parsed.success) {
      setFeedback({ kind: 'error', text: 'Fix the highlighted fields before saving.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const { res, data } = await call('PATCH', { patch: parsed.data, expectedRevision: snap.draft.revision });
      if (res.ok && data.ok) {
        setEdits({});
        setTouched({});
        setServerIssues({});
        setFeedback({ kind: 'ok', text: 'Draft saved. It is not live until you publish.' });
      } else if (res.status === 409) {
        setFeedback({ kind: 'info', text: data.error ?? 'The draft changed. Your edits are kept: review and save again.' });
      } else if (res.status === 400 && data.issues) {
        setServerIssues(Object.fromEntries(data.issues.map((i) => [i.path, i.message])));
        setFeedback({ kind: 'error', text: data.error ?? 'Some fields are not valid.' });
      } else {
        setFeedback({ kind: 'error', text: data.error ?? 'Could not save the draft.' });
      }
    } catch {
      setFeedback({ kind: 'error', text: 'Network error. Your edits are kept; try saving again.' });
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    if (!canPublish || busy) return;
    setBusy(true);
    setFeedback(null);
    publishOpRef.current = publishOpRef.current ?? newOperationId();
    try {
      const { res, data } = await call('POST', {
        action: 'publish',
        expectedRevision: snap.draft.revision,
        operationId: publishOpRef.current,
        confirmLeadRouting: confirmRouting,
      });
      if (res.ok && data.ok && data.version) {
        publishOpRef.current = null;
        setReviewOpen(false);
        setConfirmRouting(false);
        setFeedback(
          data.version.syncStatus === 'synced'
            ? { kind: 'ok', text: `Version ${data.version.versionNo} is live on colonyhub.id in both languages.` }
            : { kind: 'info', text: `Version ${data.version.versionNo} is published, but the public site did not confirm the refresh. Use Retry sync.` },
        );
      } else if (res.status === 428) {
        setFeedback({ kind: 'info', text: data.error ?? 'Confirm the new contact details first.' });
      } else if (res.status === 409) {
        publishOpRef.current = null;
        setFeedback({ kind: 'info', text: data.error ?? 'The draft changed. Review the latest changes, then publish again.' });
      } else {
        setFeedback({ kind: 'error', text: data.error ?? 'Could not publish.' });
      }
    } catch {
      // Keep the same operationId: retrying cannot create a second version.
      setFeedback({ kind: 'error', text: 'Network error. Try publishing again; it will not create a duplicate version.' });
    } finally {
      setBusy(false);
    }
  }

  async function restore(versionId: string, label: string) {
    if (!canPublish || busy) return;
    if (!window.confirm(`Restore ${label}? This publishes it as a new version and replaces the current draft.`)) return;
    setBusy(true);
    setFeedback(null);
    try {
      const { res, data } = await call('POST', {
        action: 'restore',
        versionId,
        expectedRevision: snap.draft.revision,
        operationId: newOperationId(),
      });
      if (res.ok && data.ok && data.version) {
        setEdits({});
        setFeedback({ kind: 'ok', text: `Restored as version ${data.version.versionNo}.` });
      } else {
        setFeedback({ kind: res.status === 409 ? 'info' : 'error', text: data.error ?? 'Could not restore.' });
      }
    } catch {
      setFeedback({ kind: 'error', text: 'Network error while restoring.' });
    } finally {
      setBusy(false);
    }
  }

  async function retrySync() {
    if (!canPublish || busy || !publishedVersion) return;
    setBusy(true);
    try {
      const { res, data } = await call('POST', { action: 'retry_sync', versionId: publishedVersion.id });
      setFeedback(
        res.ok && data.version?.syncStatus === 'synced'
          ? { kind: 'ok', text: 'The public site is up to date.' }
          : { kind: 'error', text: data.error ?? 'The public site still did not confirm. Try again shortly.' },
      );
    } catch {
      setFeedback({ kind: 'error', text: 'Network error while retrying.' });
    } finally {
      setBusy(false);
    }
  }

  /* ------------------------------------------------------------------ field renderer */

  function textField(props: {
    path: string;
    label: string;
    max: number;
    inherited: string;
    guideline?: number;
    multiline?: boolean;
    hint?: string;
  }) {
    const id = `ss-${props.path.replace(/\./g, '-')}`;
    const value = valueOf(props.path);
    const shown = value || props.inherited;
    const error = touched[props.path] || serverIssues[props.path] ? issues[props.path] : undefined;
    const over = props.guideline && shown.length > props.guideline;
    const describedBy = error ? `${id}-error ${id}-meta` : `${id}-meta`;
    return (
      <div className="cc-field">
        <div className="cc-ss-field-head">
          <label htmlFor={id}>{props.label}</label>
          <span className={`cc-badge ${isOverridden(props.path) ? 'cc-badge--review' : ''}`}>
            {isOverridden(props.path) ? 'Custom' : 'Default'}
          </span>
        </div>
        {props.multiline ? (
          <textarea
            id={id}
            className="cc-textarea"
            value={value}
            placeholder={props.inherited}
            disabled={!canEdit}
            rows={3}
            aria-invalid={Boolean(error)}
            aria-describedby={describedBy}
            onChange={(e) => setField(props.path, e.target.value)}
            onBlur={() => setTouched((t) => ({ ...t, [props.path]: true }))}
          />
        ) : (
          <input
            id={id}
            className="cc-input"
            value={value}
            placeholder={props.inherited}
            disabled={!canEdit}
            aria-invalid={Boolean(error)}
            aria-describedby={describedBy}
            onChange={(e) => setField(props.path, e.target.value)}
            onBlur={() => setTouched((t) => ({ ...t, [props.path]: true }))}
          />
        )}
        <div className="cc-ss-field-meta" id={`${id}-meta`}>
          <span className={over ? 'cc-ss-warn' : undefined}>
            {shown.length}
            {props.guideline ? ` / ${props.guideline} recommended` : ''} · max {props.max}
            {props.hint ? ` · ${props.hint}` : ''}
          </span>
          {canEdit && isOverridden(props.path) ? (
            <button type="button" className="cc-btn cc-btn--ghost cc-btn--sm" onClick={() => resetField(props.path)}>
              Reset to default
            </button>
          ) : null}
        </div>
        {error ? (
          <p className="cc-ss-error" id={`${id}-error`} role="alert">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  function localeSwitch() {
    return (
      <div className="cc-filters" role="group" aria-label="Language">
        {(['en', 'id'] as const).map((l) => (
          <button
            key={l}
            type="button"
            className="cc-pill"
            aria-pressed={locale === l}
            onClick={() => setLocale(l)}
          >
            {l === 'en' ? 'English' : 'Indonesian'}
          </button>
        ))}
      </div>
    );
  }

  /* ------------------------------------------------------------------ tabs */

  const pageDef = PUBLIC_PAGE_DEFS.find((p) => p.key === seoPage)!;
  const seoBase = `seo.${locale}.${seoPage}`;
  const seoNow = preview.seo[locale][seoPage];
  const seoDefault = DEFAULT_PUBLIC_SETTINGS.seo[locale][seoPage];

  const slotDef = CTA_SLOT_DEFS.find((s) => s.key === slot)!;
  const ctaNow = preview.cta[slot];
  const ctaHref = resolveCtaHref(preview, slot, locale);

  const routingChanges = snap.pendingChanges.filter((c) => LEAD_ROUTING_FIELDS.includes(c.field));
  const groupedChanges = snap.pendingChanges.filter((c) => !c.field.endsWith('whatsappE164') && !c.field.endsWith('whatsappDisplay'));

  return (
    <div className="cc-ss">
      {feedback ? (
        <div
          className={`cc-alert ${feedback.kind === 'error' ? 'cc-alert--error' : feedback.kind === 'ok' ? 'cc-alert--ok' : ''}`}
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          aria-live={feedback.kind === 'error' ? 'assertive' : 'polite'}
        >
          {feedback.text}
        </div>
      ) : null}

      {publishedVersion && publishedVersion.syncStatus === 'failed' && publishedVersion.syncAttempts >= 2 ? (
        <div className="cc-alert cc-alert--error" role="alert" aria-live="assertive">
          Public site refresh has failed {publishedVersion.syncAttempts} times in a row. An operational alert was recorded. Verify the public site URL and revalidation secret on both apps, then click Retry sync.
        </div>
      ) : null}

      <section className="cc-card cc-ss-status" aria-label="Publishing status">
        <div>
          <p className="cc-ss-status-line">
            <strong>Live:</strong>{' '}
            {publishedVersion
              ? `version ${publishedVersion.versionNo} · ${formatDate(publishedVersion.createdAt)} · ${publishedVersion.actorId}`
              : 'built-in defaults (nothing published yet)'}
          </p>
          <p className="cc-ss-status-line">
            <strong>Draft:</strong> revision {snap.draft.revision}
            {snap.pendingChanges.length > 0
              ? ` · ${snap.pendingChanges.length} unpublished change${snap.pendingChanges.length === 1 ? '' : 's'}`
              : ' · matches what is live'}
            {dirty ? ` · ${Object.keys(edits).length} unsaved edit${Object.keys(edits).length === 1 ? '' : 's'}` : ''}
          </p>
          {publishedVersion && publishedVersion.syncStatus !== 'synced' ? (
            <p className="cc-ss-status-line cc-ss-warn">
              Public site refresh {publishedVersion.syncStatus === 'failed' ? 'failed' : 'pending'}
              {publishedVersion.lastSyncError ? ` (${publishedVersion.lastSyncError})` : ''}.
            </p>
          ) : null}
        </div>
        <div className="cc-ss-actions">
          {dirty && canEdit ? (
            <>
              <button type="button" className="cc-btn cc-btn--ghost" onClick={discardEdits} disabled={busy}>
                Discard edits
              </button>
              <button type="button" className="cc-btn cc-btn--lime" onClick={saveDraft} disabled={busy}>
                {busy ? 'Saving…' : 'Save draft'}
              </button>
            </>
          ) : null}
          {canPublish && !dirty && snap.pendingChanges.length > 0 ? (
            <button type="button" className="cc-btn cc-btn--navy" onClick={() => setReviewOpen((v) => !v)} aria-expanded={reviewOpen}>
              Review &amp; publish
            </button>
          ) : null}
          {canPublish && publishedVersion && publishedVersion.syncStatus !== 'synced' ? (
            <button type="button" className="cc-btn cc-btn--ghost" onClick={retrySync} disabled={busy}>
              Retry sync
            </button>
          ) : null}
        </div>
      </section>

      {reviewOpen && canPublish ? (
        <section className="cc-card" aria-labelledby="ss-review-title">
          <h2 className="cc-card-title" id="ss-review-title">
            Review before publishing
          </h2>
          <p className="cc-ss-muted">
            These effective values change on colonyhub.id (English and Indonesian). Links are shown as they will be built.
          </p>
          <div className="cc-ss-diff" role="table" aria-label="Changes to publish">
            <div className="cc-ss-diff-row cc-ss-diff-head" role="row">
              <span role="columnheader">Field</span>
              <span role="columnheader">Now live</span>
              <span role="columnheader">After publish</span>
            </div>
            {groupedChanges.map((c) => (
              <div className="cc-ss-diff-row" role="row" key={c.field}>
                <span role="cell">{fieldLabel(c.field)}</span>
                <span role="cell" className={c.field.includes('.href.') ? 'mono' : undefined}>{c.before || 'None'}</span>
                <span role="cell" className={c.field.includes('.href.') ? 'mono' : undefined}>{c.after || 'None'}</span>
              </div>
            ))}
          </div>
          {snap.warnings.length > 0 ? (
            <ul className="cc-ss-warnings">
              {snap.warnings.map((w) => (
                <li key={w.field}>
                  <strong>{fieldLabel(w.field)}:</strong> {w.message}
                </li>
              ))}
            </ul>
          ) : null}
          {routingChanges.length > 0 ? (
            <label className="cc-ss-confirm">
              <input type="checkbox" checked={confirmRouting} onChange={(e) => setConfirmRouting(e.target.checked)} />
              <span>
                I checked the new contact details. Every WhatsApp and email link on the site will send leads to{' '}
                <strong>{routingChanges.map((c) => c.after).join(' and ')}</strong>.
              </span>
            </label>
          ) : null}
          <div className="cc-ss-actions">
            <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setReviewOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="cc-btn cc-btn--lime"
              onClick={publish}
              disabled={busy || (routingChanges.length > 0 && !confirmRouting)}
            >
              {busy ? 'Publishing…' : 'Publish to colonyhub.id'}
            </button>
          </div>
        </section>
      ) : null}

      <div className="cc-filters cc-ss-tabs" role="tablist" aria-label="Site settings sections">
        {TABS.map((t, index) => (
          <button
            key={t.key}
            ref={(el) => {
              tabRefs.current[t.key] = el;
            }}
            type="button"
            role="tab"
            id={`ss-tab-${t.key}`}
            tabIndex={tab === t.key ? 0 : -1}
            aria-selected={tab === t.key}
            aria-controls={`ss-panel-${t.key}`}
            className="cc-pill"
            onClick={() => setTab(t.key)}
            onKeyDown={(e) => onTabKeyDown(e, index)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'seo' ? (
        <section role="tabpanel" id="ss-panel-seo" aria-labelledby="ss-tab-seo" tabIndex={0} className="cc-ss-grid">
          <div className="cc-card cc-ss-stack">
            <div className="cc-field">
              <label htmlFor="ss-page">Page</label>
              <select id="ss-page" className="cc-select" value={seoPage} onChange={(e) => setSeoPage(e.target.value as PublicPageKey)}>
                {PUBLIC_PAGE_DEFS.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            {localeSwitch()}
            {textField({ path: `${seoBase}.title`, label: "Title", max: SETTINGS_LIMITS.title, guideline: SETTINGS_LIMITS.editorialTitle, inherited: seoDefault.title })}
            {textField({ path: `${seoBase}.description`, label: "Description", max: SETTINGS_LIMITS.description, guideline: SETTINGS_LIMITS.editorialDescription, inherited: seoDefault.description, multiline: true, hint: "{email} {whatsapp} {instagram} allowed" })}
            {textField({ path: `${seoBase}.ogTitle`, label: "Share title (Open Graph, X)", max: SETTINGS_LIMITS.title, inherited: seoNow.title, hint: "empty = page title" })}
            {textField({ path: `${seoBase}.ogDescription`, label: "Share description", max: SETTINGS_LIMITS.description, inherited: seoNow.description, multiline: true, hint: "empty = page description" })}
            <p className="cc-ss-muted">
              Canonical, hreflang, robots, sitemap and structured data are built by the system. Article SEO is edited on each article.
            </p>
          </div>
          <div className="cc-ss-stack">
            <div className="cc-card cc-ss-stack">
              <h2 className="cc-card-title">Search result preview</h2>
              <div className="cc-ss-serp">
                <p className="cc-ss-serp-url mono">{canonicalUrl(locale, pageDef.path)}</p>
                <p className="cc-ss-serp-title">{seoNow.title}</p>
                <p className="cc-ss-serp-desc">{seoNow.description}</p>
              </div>
            </div>
            <div className="cc-card cc-ss-stack">
              <h2 className="cc-card-title">Share preview</h2>
              <div className="cc-ss-share">
                <div className="cc-ss-share-img" aria-hidden="true">
                  <span>
                    colony<span>hub</span>
                  </span>
                </div>
                <div className="cc-ss-share-body">
                  <p className="mono cc-ss-muted">colonyhub.id</p>
                  <p className="cc-ss-share-title">{seoNow.ogTitle}</p>
                  <p className="cc-ss-share-desc">{seoNow.ogDescription}</p>
                </div>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {tab === 'cta' ? (
        <section role="tabpanel" id="ss-panel-cta" aria-labelledby="ss-tab-cta" tabIndex={0} className="cc-ss-grid">
          <div className="cc-card cc-ss-stack">
            <div className="cc-field">
              <label htmlFor="ss-slot">Placement</label>
              <select id="ss-slot" className="cc-select" value={slot} onChange={(e) => setSlot(e.target.value as CtaSlotKey)}>
                {CTA_SLOT_DEFS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
              <span className="cc-ss-muted">{slotDef.where}</span>
            </div>
            <fieldset className="cc-ss-fieldset">
              <legend>Destination</legend>
              {slotDef.allowed.map((d) => (
                <label key={d} className="cc-ss-radio">
                  <input
                    type="radio"
                    name="ss-destination"
                    value={d}
                    checked={ctaNow.destination === d}
                    disabled={!canEdit || slotDef.allowed.length === 1}
                    onChange={() => chooseDestination(d)}
                  />
                  <span>{DESTINATION_LABEL[d]}</span>
                </label>
              ))}
              {canEdit && isOverridden(`cta.${slot}.destination`) ? (
                <button type="button" className="cc-btn cc-btn--ghost cc-btn--sm" onClick={() => resetField(`cta.${slot}.destination`)}>
                  Reset destination
                </button>
              ) : null}
            </fieldset>
            {localeSwitch()}
            {textField({ path: `cta.${slot}.${locale}.label`, label: "Button label", max: SETTINGS_LIMITS.label, inherited: DEFAULT_PUBLIC_SETTINGS.cta[slot].locales[locale].label })}
            {textField({ path: `cta.${slot}.${locale}.message`, label: "Opening message (WhatsApp / email)", max: SETTINGS_LIMITS.message, inherited: DEFAULT_PUBLIC_SETTINGS.cta[slot].locales[locale].message, multiline: true, hint: ctaNow.destination === 'contact' ? 'used only if the destination is WhatsApp or email' : undefined })}
            <p className="cc-ss-muted">
              Service and package buttons keep their own context messages and always follow the official WhatsApp number and email.
            </p>
          </div>
          <div className="cc-card cc-ss-stack">
            <h2 className="cc-card-title">Preview</h2>
            <span className="cc-ss-btn-preview">{ctaNow.locales[locale].label}</span>
            <p className="cc-ss-muted">Link the visitor opens:</p>
            <p className="mono cc-ss-href">{ctaHref}</p>
          </div>
        </section>
      ) : null}

      {tab === 'contact' ? (
        <section role="tabpanel" id="ss-panel-contact" aria-labelledby="ss-tab-contact" tabIndex={0} className="cc-ss-grid">
          <div className="cc-card cc-ss-stack">
            <h2 className="cc-card-title">Official contact</h2>
            {textField({ path: "contact.whatsapp", label: "WhatsApp number", max: 20, inherited: DEFAULT_PUBLIC_SETTINGS.contact.whatsappDisplay, hint: "with country code, e.g. +62 812-3456-7890" })}
            {textField({ path: "contact.email", label: "Email", max: SETTINGS_LIMITS.email, inherited: DEFAULT_PUBLIC_SETTINGS.contact.email })}
            <p className="cc-ss-muted">
              One number and one email for the whole site: header and footer links, the floating chat, contact page, service and package buttons, structured data and llms.txt.
            </p>
          </div>
          <div className="cc-ss-stack">
            <div className="cc-card cc-ss-stack">
              <h2 className="cc-card-title">Instagram</h2>
              <label className="cc-ss-radio">
                <input
                  type="checkbox"
                  checked={preview.social.instagram.enabled}
                  disabled={!canEdit}
                  onChange={(e) => toggleInstagram(e.target.checked)}
                />
                <span>Show the Instagram profile on the site and in structured data</span>
              </label>
              {textField({ path: "social.instagram.url", label: "Profile URL", max: 200, inherited: DEFAULT_PUBLIC_SETTINGS.social.instagram.url, hint: "https://instagram.com/name" })}
            </div>
            <div className="cc-card cc-ss-stack">
              <h2 className="cc-card-title">Effective values</h2>
              <dl className="cc-ss-dl">
                <dt>WhatsApp shown as</dt>
                <dd className="mono">{preview.contact.whatsappDisplay}</dd>
                <dt>WhatsApp link</dt>
                <dd className="mono">{`https://wa.me/${preview.contact.whatsappDigits}`}</dd>
                <dt>Email</dt>
                <dd className="mono">{preview.contact.email}</dd>
                <dt>Profiles in structured data</dt>
                <dd className="mono">{preview.sameAs.length ? preview.sameAs.join(', ') : 'none'}</dd>
              </dl>
            </div>
          </div>
        </section>
      ) : null}

      {tab === 'history' ? (
        <section role="tabpanel" id="ss-panel-history" aria-labelledby="ss-tab-history" tabIndex={0} className="cc-ss-stack">
          <div className="cc-card">
            <div className="cc-card-head">
              <h2 className="cc-card-title">Published versions</h2>
              {canPublish && publishedVersion ? (
                <button type="button" className="cc-btn cc-btn--ghost cc-btn--sm" disabled={busy} onClick={() => restore('defaults', 'the built-in defaults')}>
                  Restore defaults
                </button>
              ) : null}
            </div>
            {snap.versions.length === 0 ? (
              <p className="cc-ss-muted">Nothing published yet. The site uses the built-in defaults.</p>
            ) : (
              <ul className="cc-list">
                {snap.versions.map((v) => (
                  <li key={v.id} className={`cc-list-row ${v.id === publishedVersion?.id ? 'cc-list-row--active' : ''}`}>
                    <div className="cc-list-main">
                      <span className="cc-list-title">
                        Version {v.versionNo} · {v.kind === 'restore' ? 'restore' : 'publish'}
                        {v.id === publishedVersion?.id ? ' · live' : ''}
                      </span>
                      <span className="cc-list-meta">
                        {formatDate(v.createdAt)} · {v.actorId} · sync {v.syncStatus}
                        {v.syncAttempts > 1 ? ` (${v.syncAttempts} attempts)` : ''}
                      </span>
                    </div>
                    {canPublish && v.id !== publishedVersion?.id ? (
                      <button type="button" className="cc-btn cc-btn--ghost cc-btn--sm" disabled={busy} onClick={() => restore(v.id, `version ${v.versionNo}`)}>
                        Restore
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="cc-card">
            <h2 className="cc-card-title">Activity</h2>
            {snap.audit.length === 0 ? (
              <p className="cc-ss-muted">No activity yet.</p>
            ) : (
              <ul className="cc-list">
                {snap.audit.map((a) => (
                  <li key={a.id} className="cc-list-row">
                    <div className="cc-list-main">
                      <span className="cc-list-title">
                        {a.action.replace(/_/g, ' ')} · {a.result}
                      </span>
                      <span className="cc-list-meta">
                        {formatDate(a.createdAt)} · {a.actorId}
                        {a.fields.length ? ` · ${a.fields.slice(0, 4).map(fieldLabel).join(', ')}${a.fields.length > 4 ? ` +${a.fields.length - 4}` : ''}` : ''}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}
