'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { LOCALE_LABELS, EmptyState, Fact, formatDate, RefusalAlert, SidePanel, UNIT_LABELS, useMutation, useNotice, type Refusal } from '../shared';
import { ConfirmDialog } from '../proposals/ConfirmDialog';
import { ProjectFinancePanel } from '../finance/ProjectFinance';
import { MODEL_LABELS } from '../proposals/labels';
import type { LinkTarget } from '../proposals/link-maker';
import { ReviewLinkDialog } from '../proposals/ReviewLink';
import { CycleList } from './CycleList';
import { canBeRequested, DeliverableList } from './DeliverableList';
import { STAGE_LABELS } from './labels';
import { LinkList } from './LinkList';
import { MilestoneList } from './MilestoneList';
import { MoveDialog } from './MoveDialog';
import { Due, ProjectStatusBadge } from './parts';
import { EndProjectDialog, NotesForm, ProjectForm } from './ProjectForms';
import { ReviewPointList } from './ReviewPointList';
import type { Assignee, DeliverableView, ProjectAccess, ProjectView, ReviewPointView } from './types';

const TABS = {
  deliverable: 'Deliverable',
  milestone: 'Milestone',
  review: 'Titik review',
  siklus: 'Siklus bulanan',
  tautan: 'Tautan',
  catatan: 'Catatan',
} as const;
type Tab = keyof typeof TABS;

/** What goes to the client: a result, for a review point or not, or a new link for one that was sent. */
type Sending = { item: DeliverableView; point: ReviewPointView | null } | { linkId: string };

/** One project. Closed or anonymized it can only be read. */
export function ProjectDetailView({
  detail,
  assignees,
  whatsappDigits,
  canSeeClient,
  canSeeProposal,
  today,
  startsWithMilestones,
  profit,
  canBill,
  webUrl,
  next,
  access: granted,
}: {
  detail: ProjectView;
  assignees: Assignee[];
  /** Of the main contact. Null for people who may not see clients. */
  whatsappDigits: string | null;
  canSeeClient: boolean;
  canSeeProposal: boolean;
  today: string;
  startsWithMilestones: boolean;
  /** From `getProjectProfit`, or null for people who may not see money. */
  profit: { income: number; expense: number; profit: number } | null;
  /** `finance:view` and `finance:create`. */
  canBill: boolean;
  /** Of the public site, where the client opens the link. */
  webUrl: string;
  /** What this person may start from the project in Reports and Portfolio. */
  next: { report: boolean; work: boolean; testimonial: boolean };
  access: ProjectAccess;
}) {
  const { project, clientName, leadMemberName, proposal, isAnonymized } = detail;
  const isOpen = project.status === 'berjalan' || project.status === 'jeda';
  const canWrite = isOpen && !isAnonymized;
  const access: ProjectAccess = canWrite
    ? granted
    : { create: false, edit: false, publish: false, delete: false, money: granted.money };
  const [tab, setTab] = useState<Tab>(startsWithMilestones ? 'milestone' : 'deliverable');
  const [dialog, setDialog] = useState<'move' | 'edit' | 'notes' | 'close' | 'cancel' | 'reopen' | null>(null);
  const [picking, setPicking] = useState<ReviewPointView | null>(null);
  const [sending, setSending] = useState<Sending | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const { busy, send } = useMutation();
  const notify = useNotice();
  const starts = [
    { href: `/reports?project=${project.id}`, text: 'Buat laporan', may: next.report },
    { href: `/portfolio?project=${project.id}`, text: 'Jadikan portofolio', may: next.work },
    { href: `/portfolio?tab=testimoni&project=${project.id}`, text: 'Minta testimoni', may: next.testimonial },
  ].filter(({ may }) => may && !isAnonymized && project.status !== 'batal');
  const top = useRef<HTMLHeadingElement>(null);
  const closeDialog = () => setDialog(null);
  const requestable = detail.deliverables.items.filter(canBeRequested);
  const waiting = detail.deliverables.items.filter(({ status }) => status === 'review').length;
  const tabs = (Object.keys(TABS) as Tab[]).filter((name) => name !== 'siklus' || project.model !== 'seed');

  // The button that opened a dialog can be gone by the time the dialog closes, and the focus with it.
  const isBusyWithDialog = dialog !== null || sending !== null || picking !== null;
  const hasOpened = useRef(false);
  useEffect(() => {
    if (isBusyWithDialog) hasOpened.current = true;
    if (isBusyWithDialog || !hasOpened.current) return;
    const active = document.activeElement;
    if (!active || active === document.body || active.closest('.cc-panel')) top.current?.focus({ preventScroll: true });
  }, [isBusyWithDialog, project.status]);

  const change = async (patch: Record<string, string>, text: string) => {
    if (busy) return;
    setRefusal(null);
    const answer = await send({
      method: 'PATCH',
      url: `/api/business/projects/${project.id}`,
      body: { expectedRevision: project.revision, patch },
    });
    if (answer?.ok) notify(text);
    else if (answer) setRefusal(answer);
  };
  const saved = (text: string) => {
    closeDialog();
    notify(text);
  };
  const target: LinkTarget | null =
    sending === null
      ? null
      : 'linkId' in sending
        ? sending
        : { deliverableId: sending.item.id, revision: sending.item.revision, reviewPointId: sending.point?.id ?? null };
  const about = sending && 'item' in sending ? sending : null;

  return (
    <>
      <div className="cc-page-head cc-client-head">
        <div>
          <Link href="/projects" className="cc-text-link">
            Semua proyek
          </Link>
          <h1 ref={top} tabIndex={-1} className="cc-anywhere">
            {project.name}
          </h1>
          <div className="cc-list-meta">
            <ProjectStatusBadge status={project.status} />
            <span>Tahap: {STAGE_LABELS[project.stage]}</span>
            {canSeeClient ? (
              <Link href={`/clients/${project.clientId}`} className="cc-text-link">
                {clientName}
              </Link>
            ) : (
              <span className="cc-anywhere">{clientName}</span>
            )}
            {isOpen ? <Due date={project.dueOn} today={today} empty="Tanpa tenggat" /> : null}
          </div>
        </div>
        <div className="cc-actions">
          {access.edit ? (
            <>
              <button type="button" className="cc-btn cc-btn--navy" aria-haspopup="dialog" onClick={() => setDialog('move')}>
                Pindahkan
              </button>
              <button
                type="button"
                className="cc-btn cc-btn--ghost"
                aria-disabled={busy}
                onClick={() =>
                  project.status === 'jeda'
                    ? change({ status: 'berjalan' }, 'Proyek dilanjutkan.')
                    : change({ status: 'jeda' }, 'Proyek dijeda.')
                }
              >
                {project.status === 'jeda' ? 'Lanjutkan' : 'Jeda'}
              </button>
              <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setDialog('close')}>
                Selesaikan
              </button>
            </>
          ) : null}
          {access.delete ? (
            <button type="button" className="cc-btn cc-btn--danger" onClick={() => setDialog('cancel')}>
              Batalkan
            </button>
          ) : null}
          {granted.edit && !isAnonymized && project.status === 'selesai' ? (
            <button type="button" className="cc-btn cc-btn--navy" onClick={() => setDialog('reopen')}>
              Buka lagi
            </button>
          ) : null}
        </div>
      </div>

      {isAnonymized ? (
        <p className="cc-alert">Data pribadi klien ini sudah dihapus, jadi proyeknya tidak bisa diubah.</p>
      ) : project.status === 'selesai' ? (
        <p className="cc-alert">Proyek ini sudah selesai. Buka lagi untuk mengubah isinya.</p>
      ) : project.status === 'batal' ? (
        <p className="cc-alert">Proyek ini dibatalkan dan tidak bisa dibuka lagi.</p>
      ) : null}
      {refusal ? <RefusalAlert refusal={refusal} /> : null}

      <section className="cc-card cc-stack" aria-labelledby="project-summary">
        <div className="cc-section-head">
          <h2 id="project-summary" className="cc-card-title">
            Ringkasan
          </h2>
          {access.edit ? (
            <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setDialog('edit')}>
              Ubah proyek
            </button>
          ) : null}
        </div>
        <dl className="cc-facts cc-facts--wide">
          <Fact term="Model">{MODEL_LABELS[project.model]}</Fact>
          <Fact term="Unit">{project.units.map((unit) => UNIT_LABELS[unit]).join(', ')}</Fact>
          <Fact term="Penanggung jawab" empty="Belum ada">
            {leadMemberName}
          </Fact>
          <Fact term="Mulai">{formatDate(project.startOn)}</Fact>
          <Fact term="Tenggat" empty="Tanpa tenggat">
            {project.dueOn ? formatDate(project.dueOn) : null}
          </Fact>
          {project.closedOn ? <Fact term="Ditutup">{formatDate(project.closedOn)}</Fact> : null}
          {project.cancelReason ? <Fact term="Alasan dibatalkan">{project.cancelReason}</Fact> : null}
          {proposal ? (
            <Fact term="Proposal">
              {canSeeProposal ? (
                <Link href={`/proposals/${proposal.id}`} className="cc-text-link">
                  {proposal.number}, versi {proposal.versionNo}
                </Link>
              ) : (
                `${proposal.number}, versi ${proposal.versionNo}`
              )}
            </Fact>
          ) : null}
        </dl>
        {starts.length > 0 ? (
          <div className="cc-actions">
            {starts.map(({ href, text }) => (
              <Link key={href} href={href} className="cc-btn cc-btn--ghost">
                {text}
              </Link>
            ))}
          </div>
        ) : null}
      </section>
      {profit ? (
        <ProjectFinancePanel projectId={project.id} clientId={project.clientId} profit={profit} canCreate={canBill} />
      ) : null}

      <div role="group" aria-label="Bagian proyek" className="cc-filters">
        {tabs.map((name) => (
          <button key={name} type="button" className="cc-pill" aria-pressed={tab === name} onClick={() => setTab(name)}>
            {TABS[name]}
          </button>
        ))}
      </div>

      {tab === 'deliverable' ? (
        <DeliverableList
          detail={detail}
          assignees={assignees}
          today={today}
          access={access}
          onRequest={(item) => setSending({ item, point: null })}
          onReissue={(linkId) => setSending({ linkId })}
        />
      ) : tab === 'milestone' ? (
        <MilestoneList detail={detail} today={today} access={access} canBill={canBill} />
      ) : tab === 'review' ? (
        <ReviewPointList
          detail={detail}
          today={today}
          access={access}
          canRequest={requestable.length > 0}
          onRequest={setPicking}
        />
      ) : tab === 'siklus' ? (
        <CycleList detail={detail} today={today} access={access} />
      ) : tab === 'tautan' ? (
        <LinkList detail={detail} access={access} />
      ) : (
        <section className="cc-card cc-stack" aria-labelledby="project-notes">
          <div className="cc-section-head">
            <h2 id="project-notes" className="cc-card-title">
              Catatan
            </h2>
            {access.edit ? (
              <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setDialog('notes')}>
                Ubah catatan
              </button>
            ) : null}
          </div>
          {project.notes ? <p className="cc-multiline">{project.notes}</p> : <EmptyState>Belum ada catatan.</EmptyState>}
        </section>
      )}

      <MoveDialog
        project={dialog === 'move' ? project : null}
        onClose={closeDialog}
        onMove={(stage) => {
          closeDialog();
          void change({ stage }, `Proyek dipindahkan ke ${STAGE_LABELS[stage]}.`);
        }}
      />
      <SidePanel open={dialog === 'edit'} onClose={closeDialog} title="Ubah proyek">
        <ProjectForm project={project} assignees={assignees} onCancel={closeDialog} onSaved={() => saved('Proyek tersimpan.')} />
      </SidePanel>
      <SidePanel open={dialog === 'notes'} onClose={closeDialog} title="Ubah catatan">
        <NotesForm project={project} onCancel={closeDialog} onSaved={() => saved('Catatan tersimpan.')} />
      </SidePanel>
      <EndProjectDialog
        verb={dialog === 'close' || dialog === 'cancel' ? dialog : null}
        project={project}
        waiting={waiting}
        onClose={closeDialog}
        onDone={() => saved(dialog === 'cancel' ? 'Proyek dibatalkan.' : 'Proyek selesai.')}
      />
      <ConfirmDialog
        open={dialog === 'reopen'}
        title="Buka lagi proyek"
        submitLabel="Buka lagi"
        mutation={{
          method: 'POST',
          url: `/api/business/projects/${project.id}/reopen`,
          body: { expectedRevision: project.revision },
        }}
        onClose={closeDialog}
        onDone={() => saved('Proyek dibuka lagi.')}
      >
        <p>Proyek kembali ke papan dengan status Berjalan, dan isinya bisa diubah lagi.</p>
      </ConfirmDialog>
      <SidePanel open={picking !== null} onClose={() => setPicking(null)} title="Pilih hasil untuk klien" variant="dialog">
        {picking ? (
          <div className="cc-stack">
            <p className="cc-anywhere">Untuk titik review {picking.title}. Hasil mana yang perlu disetujui klien?</p>
            <ul className="cc-stack cc-stack--tight">
              {requestable.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="cc-btn cc-btn--ghost"
                    onClick={() => {
                      setPicking(null);
                      setSending({ item, point: picking });
                    }}
                  >
                    {item.title}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </SidePanel>
      <ReviewLinkDialog
        target={target}
        subject="deliverable"
        title={about ? 'Minta persetujuan klien' : 'Buat tautan baru'}
        submitLabel={about ? 'Buat tautan' : 'Buat tautan baru'}
        webUrl={webUrl}
        locale={detail.clientLocale}
        whatsappDigits={whatsappDigits}
        onClose={() => setSending(null)}
      >
        {about ? (
          <>
            <dl className="cc-facts">
              <Fact term="Hasil">{about.item.title}</Fact>
              <Fact term="Yang dibuka klien">{about.item.linkUrl}</Fact>
              {about.point ? <Fact term="Titik review">{about.point.title}</Fact> : null}
              <Fact term="Bahasa halaman">{LOCALE_LABELS[detail.clientLocale]}</Fact>
            </dl>
            <p>
              Klien bisa menyetujui atau meminta revisi selama 14 hari. Pastikan tautan hasilnya bisa dibuka tanpa login.
            </p>
          </>
        ) : (
          <p>Tautan lama berhenti berlaku. Klien punya 14 hari lagi untuk menjawab lewat tautan yang baru.</p>
        )}
      </ReviewLinkDialog>
    </>
  );
}
