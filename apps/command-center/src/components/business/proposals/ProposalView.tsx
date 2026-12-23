'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatRupiah, type ProposalDraft } from '@colonyhub/content/business';
import type { ProposalRecord } from '@colonyhub/db';
import { formatDate, LOCALE_LABELS, useNotice } from '../shared';
import { ConfirmDialog } from './ConfirmDialog';
import { DecisionPanel } from './DecisionPanel';
import { moneyOfDraft } from './draft-form';
import { ProposalStatusBadge } from './parts';
import { ProposalContent } from './ProposalContent';
import { EditSentDialog, isFinal, ProposalEditor } from './ProposalEditor';
import { ReviewLinkDialog } from './ReviewLink';
import type { AsJson, ClientExtras, ProposalAccess, ProposalView as View } from './types';

/** One object, so that nothing refused twice in a row is no change. */
const NONE: Record<string, string> = {};

/** One proposal: to edit, to send and to follow what the client answers. */
export function ProposalView({
  detail: { proposal, clientName, links },
  client,
  isAnonymized,
  today,
  webUrl,
  access: granted,
}: {
  detail: View;
  /** Null for people who may not see clients. */
  client: ClientExtras | null;
  isAnonymized: boolean;
  today: string;
  /** Of the public site, where the client opens the link. */
  webUrl: string;
  access: ProposalAccess;
}) {
  // Nothing can be written for an anonymized client, whoever asks.
  const access = isAnonymized ? { edit: false, publish: false, delete: false } : granted;
  const { status } = proposal;
  const isDraft = status === 'draft';
  const canEdit = access.edit && !isFinal(status);
  const [isEditing, setIsEditing] = useState(false);
  const [isAware, setIsAware] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [dialog, setDialog] = useState<'edit' | 'cancel' | null>(null);
  const [sending, setSending] = useState<AsJson<ProposalRecord> | null>(null);
  const [reissuing, setReissuing] = useState<string | null>(null);
  const [refused, setRefused] = useState(NONE);
  const top = useRef<HTMLHeadingElement>(null);
  const notify = useNotice();
  const onDirty = useCallback((next: boolean) => setIsDirty(next), []);

  // An open editor stays for what was typed in it, whatever happened to the proposal meanwhile.
  const showsEditor = (canEdit && (isDraft || isEditing)) || isDirty;
  const wasDraft = useRef(isDraft);
  const latestDirty = useRef(isDirty);
  latestDirty.current = isDirty;
  useEffect(() => {
    // Sent or cancelled: back to reading. Saved: the draft has no link that could be closed.
    if (wasDraft.current !== isDraft) {
      // With something typed in it, it is still open after a save until this page has caught up.
      setIsEditing(!isDraft && latestDirty.current);
      setIsAware(false);
    }
    wasDraft.current = isDraft;
  }, [isDraft]);

  // The button that opened a dialog can be gone by the time the dialog closes, and the focus with it.
  const isOpen = dialog !== null || sending !== null || reissuing !== null;
  const hasOpened = useRef(false);
  useEffect(() => {
    if (isOpen) hasOpened.current = true;
    if (isOpen || !hasOpened.current) return;
    const active = document.activeElement;
    // Still in the panel means that the panel had nowhere to give the focus back to.
    if (!active || active === document.body || active.closest('.cc-panel')) top.current?.focus({ preventScroll: true });
  }, [isOpen, status, showsEditor]);

  const stopEditing = () => {
    setIsDirty(false);
    setIsEditing(false);
    setIsAware(false);
    top.current?.focus();
  };
  const leadTitle = client?.leads.find(({ id }) => id === proposal.leadId)?.title;
  const target = sending ? { proposalId: sending.id, revision: sending.revision } : null;

  return (
    <>
      <div className="cc-page-head cc-client-head">
        <div>
          <Link href="/proposals" className="cc-text-link">
            Semua proposal
          </Link>
          <h1 ref={top} tabIndex={-1} className="cc-anywhere">
            {proposal.title}
          </h1>
          <div className="cc-list-meta">
            <ProposalStatusBadge status={status} />
            <span>{proposal.number ?? 'Belum bernomor'}</span>
            {proposal.currentVersion > 0 ? <span>Versi terkirim: {proposal.currentVersion}</span> : null}
            {client ? (
              <Link href={`/clients/${proposal.clientId}`} className="cc-text-link">
                {clientName}
              </Link>
            ) : (
              <span className="cc-anywhere">{clientName}</span>
            )}
          </div>
        </div>
        <div className="cc-actions">
          {proposal.currentVersion > 0 ? (
            <Link href={`/proposals/${proposal.id}/print`} className="cc-btn cc-btn--ghost">
              Cetak
            </Link>
          ) : null}
          {canEdit && !isDraft && !showsEditor ? (
            <button type="button" className="cc-btn cc-btn--navy" onClick={() => setDialog('edit')}>
              Ubah proposal
            </button>
          ) : null}
          {isDraft && access.publish && !showsEditor ? (
            <button type="button" className="cc-btn cc-btn--lime" onClick={() => setSending(proposal)}>
              Kirim…
            </button>
          ) : null}
          {isDraft && access.delete ? (
            <button type="button" className="cc-btn cc-btn--danger" onClick={() => setDialog('cancel')}>
              Batalkan proposal
            </button>
          ) : null}
        </div>
      </div>

      {isAnonymized ? (
        <p className="cc-alert">Data pribadi klien ini sudah dihapus, jadi proposalnya tidak bisa diubah atau dikirim.</p>
      ) : status === 'dibatalkan' ? (
        <p className="cc-alert">Proposal ini dibatalkan. Untuk melanjutkan, buat proposal baru.</p>
      ) : null}
      {!showsEditor && Object.keys(refused).length > 0 ? (
        <p role="alert" className="cc-alert cc-alert--error">
          Proposal ini belum lengkap, jadi belum bisa dikirim. Minta orang yang boleh mengubahnya untuk melengkapi.
        </p>
      ) : null}

      <DecisionPanel links={links} status={status} canManage={access.publish} onReissue={setReissuing} />

      {showsEditor ? (
        <ProposalEditor
          proposal={proposal}
          client={client}
          today={today}
          isAware={isAware}
          canSend={access.publish}
          refused={refused}
          onSaved={() => setRefused(NONE)}
          onSend={setSending}
          onDirty={onDirty}
          onStop={stopEditing}
        />
      ) : (
        <ProposalContent draft={proposal.draftJson} validUntil={proposal.validUntil} leadTitle={leadTitle} />
      )}

      <EditSentDialog
        open={dialog === 'edit'}
        status={status}
        submitLabel="Lanjut mengubah"
        onClose={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          setIsAware(true);
          setIsEditing(true);
        }}
      />
      <ConfirmDialog
        open={dialog === 'cancel'}
        title="Batalkan proposal"
        submitLabel="Batalkan proposal"
        cancelLabel="Kembali"
        isDanger
        mutation={{
          method: 'POST',
          url: `/api/business/proposals/${proposal.id}/cancel`,
          body: { expectedRevision: proposal.revision },
        }}
        onClose={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          setIsDirty(false);
          notify('Proposal dibatalkan.');
        }}
      >
        <p>
          Proposal yang dibatalkan tidak bisa diubah atau dikirim lagi.
          {isDirty ? ' Perubahan yang belum disimpan ikut hilang.' : ''}
        </p>
      </ConfirmDialog>
      <ReviewLinkDialog
        target={target}
        title="Kirim proposal"
        submitLabel="Kirim dan buat tautan"
        webUrl={webUrl}
        locale={sending?.locale ?? proposal.locale}
        whatsappDigits={client?.whatsappDigits ?? null}
        onClose={() => setSending(null)}
        onDone={() => setRefused(NONE)}
        onRefused={({ code, issues }) => {
          if (code !== 'proposal_incomplete') return false;
          setSending(null);
          setRefused(issues);
          return true;
        }}
      >
        {sending ? <SendSummary draft={sending.draftJson} proposal={sending} clientName={clientName} /> : null}
      </ReviewLinkDialog>
      <ReviewLinkDialog
        target={reissuing ? { linkId: reissuing } : null}
        title="Buat tautan baru"
        submitLabel="Buat tautan baru"
        webUrl={webUrl}
        locale={proposal.locale}
        whatsappDigits={client?.whatsappDigits ?? null}
        onClose={() => setReissuing(null)}
      >
        <p>Tautan lama berhenti berlaku. Klien hanya bisa membuka proposal ini lewat tautan yang baru.</p>
        <p>Isi proposal dan versinya tidak berubah.</p>
      </ReviewLinkDialog>
    </>
  );
}

function SendSummary({
  draft,
  proposal,
  clientName,
}: {
  draft: ProposalDraft;
  proposal: Pick<ProposalRecord, 'currentVersion' | 'validUntil'>;
  clientName: string;
}) {
  const { once, monthly } = moneyOfDraft(draft);
  const free = draft.lines.filter(({ amount }) => amount === 0).length;
  return (
    <>
      <p>
        Versi {proposal.currentVersion + 1} disimpan apa adanya, lalu tautan untuk <strong className="cc-anywhere">{clientName}</strong>{' '}
        dibuat. Anda sendiri yang mengirimkan tautannya.
      </p>
      <dl className="cc-facts">
        <div>
          <dt>Sekali bayar</dt>
          <dd>{formatRupiah(once.total)}</dd>
        </div>
        {monthly.total > 0 ? (
          <div>
            <dt>Per bulan</dt>
            <dd>{formatRupiah(monthly.total)}</dd>
          </div>
        ) : null}
        <div>
          <dt>Berlaku sampai</dt>
          <dd>{proposal.validUntil ? formatDate(proposal.validUntil) : 'Belum diisi'}</dd>
        </div>
        <div>
          <dt>Bahasa</dt>
          <dd>{LOCALE_LABELS[draft.locale]}</dd>
        </div>
      </dl>
      {free > 0 ? <p className="cc-alert">{free} baris harga tertulis Rp0. Klien akan melihatnya begitu.</p> : null}
    </>
  );
}
