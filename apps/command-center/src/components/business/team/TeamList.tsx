'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { formatRupiah, formatWhatsappDisplay } from '@colonyhub/content/business';
import type { MemberWork } from '@colonyhub/db';
import { ContactLinks } from '../clients/parts';
import { ConfirmDialog } from '../proposals/ConfirmDialog';
import { LOAD_LABELS } from '../projects/labels';
import { DeliverableStatusBadge, Due } from '../projects/parts';
import {
  EmptyState,
  Fact,
  LimitNote,
  LoadingState,
  RefusalAlert,
  SidePanel,
  UNIT_LABELS,
  useMutation,
  useNotice,
  useReading,
  type ListData,
  type Refusal,
} from '../shared';
import { RATE_UNIT_LABELS, TEAM_KIND_LABELS } from './labels';
import { TeamMemberForm } from './TeamMemberForm';
import type { MemberDetail, MemberRow, TeamAccess } from './types';

/** Who works at colonyhub and how much they have to do, active people first. */
export function TeamList({ initial, today, access }: { initial: ListData<MemberRow>; today: string; access: TeamAccess }) {
  const [isAdding, setIsAdding] = useState(false);
  const [openedId, setOpenedId] = useState<string | null>(null);
  const notify = useNotice();
  const { items, limitReached } = initial;
  const opened = items.find(({ member }) => member.id === openedId);
  return (
    <>
      <div className="cc-page-head">
        <h1>Tim</h1>
        {access.create ? (
          <button type="button" className="cc-btn cc-btn--lime" onClick={() => setIsAdding(true)}>
            + Tambah anggota
          </button>
        ) : null}
      </div>
      <section className="cc-card cc-stack" aria-labelledby="team-load">
        <h2 id="team-load" className="cc-card-title">
          Anggota dan beban kerja
        </h2>
        {items.length === 0 ? (
          <EmptyState>Belum ada anggota tim.</EmptyState>
        ) : (
          <ul className="cc-list">
            {items.map((row) => (
              <li key={row.member.id} className="cc-list-row cc-client-row">
                <div className="cc-list-main">
                  <p className="cc-list-title">{row.member.name}</p>
                  <p className="cc-list-meta">
                    <span>{TEAM_KIND_LABELS[row.member.kind]}</span>
                    <span>{row.member.units.map((unit) => UNIT_LABELS[unit]).join(', ') || 'Unit belum diisi'}</span>
                    {row.member.status === 'nonaktif' ? <span className="cc-badge cc-badge--archived">Nonaktif</span> : null}
                  </p>
                </div>
                <Load row={row} />
                <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setOpenedId(row.member.id)}>
                  Buka<span className="cc-sr"> {row.member.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <LimitNote reached={limitReached} count={items.length} />
      </section>

      <SidePanel open={isAdding} onClose={() => setIsAdding(false)} title="Tambah anggota">
        <TeamMemberForm
          canLinkAccount={access.edit}
          canSeeMoney={access.money}
          onCancel={() => setIsAdding(false)}
          onSaved={() => {
            setIsAdding(false);
            notify('Anggota tim tersimpan.');
          }}
        />
      </SidePanel>
      <SidePanel open={openedId !== null} onClose={() => setOpenedId(null)} title={opened?.member.name ?? 'Anggota tim'}>
        {openedId ? <MemberPanel key={openedId} memberId={openedId} today={today} access={access} /> : null}
      </SidePanel>
    </>
  );
}

/** The bar repeats what the numbers say, so it is hidden from screen readers. */
function Load({ row: { member, active, state, dueThisWeek, overdue } }: { row: MemberRow }) {
  const isGone = member.status === 'nonaktif';
  const share = Math.min(100, Math.round((active / member.maxActive) * 100));
  return (
    <div className="cc-load">
      <p>
        {isGone ? (
          active > 0 ? (
            <span className="cc-due--late">{active} deliverable perlu dipindahkan</span>
          ) : (
            'Tidak ada pekerjaan aktif'
          )
        ) : (
          <>
            <strong>
              {active} dari {member.maxActive}
            </strong>{' '}
            aktif, {LOAD_LABELS[state]}
          </>
        )}
      </p>
      {isGone ? null : (
        <div className={`cc-load-bar cc-load-bar--${state}`} aria-hidden>
          <span style={{ width: `${share}%` }} />
        </div>
      )}
      {dueThisWeek > 0 || overdue > 0 ? (
        <p className="cc-list-meta">
          {dueThisWeek > 0 ? <span>{dueThisWeek} tenggat minggu ini</span> : null}
          {overdue > 0 ? <span className="cc-due--late">{overdue} terlambat</span> : null}
        </p>
      ) : null}
    </div>
  );
}

function MemberPanel({ memberId, today, access }: { memberId: string; today: string; access: TeamAccess }) {
  const { data, loading, error, reload } = useReading<MemberDetail>(`/api/business/team/${memberId}`);
  const [isEditing, setIsEditing] = useState(false);
  const [isStopping, setIsStopping] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [saved, setSaved] = useState('');
  const { busy, send } = useMutation();
  const message = useRef<HTMLParagraphElement>(null);
  // The form or the button that had the focus is gone after a save.
  useEffect(() => {
    if (saved) message.current?.focus();
  }, [saved]);

  if (!data) {
    return error ? <RefusalAlert refusal={error} onRetry={reload} /> : <LoadingState text="Memuat anggota tim…" />;
  }
  const { member, work } = data;
  const isGone = member.status === 'nonaktif';
  // Until the member is read again after a save, the revision is the old one.
  const isWaiting = loading || busy;
  const finish = (text: string) => {
    setIsEditing(false);
    setIsStopping(false);
    setRefusal(null);
    setSaved(text);
    reload();
  };
  const takeBack = async () => {
    if (isWaiting) return;
    setSaved('');
    const { name, kind, units, revision } = member;
    const answer = await send({
      method: 'PATCH',
      url: `/api/business/team/${memberId}`,
      body: { expectedRevision: revision, patch: { name, kind, units, status: 'aktif' } },
    });
    if (answer?.ok) finish('Anggota ini aktif lagi.');
    else if (answer) setRefusal(answer);
  };

  if (isEditing) {
    return (
      <TeamMemberForm
        member={member}
        canLinkAccount={access.edit}
        canSeeMoney={access.money}
        onCancel={() => setIsEditing(false)}
        onSaved={() => finish('Perubahan tersimpan.')}
      />
    );
  }
  return (
    <div className="cc-stack">
      {error ? <RefusalAlert refusal={error} onRetry={reload} /> : null}
      {refusal ? <RefusalAlert refusal={refusal} /> : null}
      <p ref={message} role="status" tabIndex={-1} className={saved ? 'cc-alert cc-alert--ok' : 'cc-sr'}>
        {saved}
      </p>
      {isGone ? <p className="cc-alert">Anggota ini nonaktif, jadi tidak bisa mendapat pekerjaan baru.</p> : null}
      <Load row={data} />
      <ContactLinks contact={member} name={member.name} />
      {access.edit || access.delete ? (
        <div className="cc-actions">
          {access.edit ? (
            <button
              type="button"
              className="cc-btn cc-btn--navy"
              aria-disabled={isWaiting}
              onClick={() => {
                if (isWaiting) return;
                setSaved('');
                setRefusal(null);
                setIsEditing(true);
              }}
            >
              Ubah
            </button>
          ) : null}
          {access.edit && isGone ? (
            <button type="button" className="cc-btn cc-btn--ghost" aria-disabled={isWaiting} onClick={takeBack}>
              Aktifkan lagi
            </button>
          ) : null}
          {access.delete && !isGone ? (
            <button
              type="button"
              className="cc-btn cc-btn--danger"
              aria-disabled={isWaiting}
              onClick={() => (isWaiting ? undefined : setIsStopping(true))}
            >
              Nonaktifkan
            </button>
          ) : null}
        </div>
      ) : null}
      <dl className="cc-facts">
        <Fact term="Jenis">{TEAM_KIND_LABELS[member.kind]}</Fact>
        <Fact term="Unit">{member.units.map((unit) => UNIT_LABELS[unit]).join(', ')}</Fact>
        <Fact term="WhatsApp">{member.whatsappDigits ? formatWhatsappDisplay(member.whatsappDigits) : null}</Fact>
        <Fact term="Email">{member.email}</Fact>
        {access.money ? (
          <Fact term="Tarif">
            {typeof member.defaultRate === 'number' && member.rateUnit
              ? `${formatRupiah(member.defaultRate)} ${RATE_UNIT_LABELS[member.rateUnit]}`
              : null}
          </Fact>
        ) : null}
      </dl>
      {work ? <WorkList items={work.items} limitReached={work.limitReached} today={today} /> : null}

      <ConfirmDialog
        open={isStopping}
        title="Nonaktifkan anggota"
        submitLabel="Nonaktifkan"
        isDanger
        mutation={{
          method: 'POST',
          url: `/api/business/team/${memberId}/deactivate`,
          body: { expectedRevision: member.revision },
        }}
        onClose={() => setIsStopping(false)}
        onDone={() => finish('Anggota ini nonaktif.')}
      >
        <p>
          {member.name} tidak bisa mendapat pekerjaan baru. Pekerjaan yang ada tetap tercatat atas namanya sampai
          dipindahkan.
        </p>
        <p>Akun Command Center miliknya tidak ikut ditutup. Itu diatur di Pengaturan.</p>
      </ConfirmDialog>
    </div>
  );
}

function WorkList({ items, limitReached, today }: { items: MemberWork[]; limitReached: boolean; today: string }) {
  return (
    <section className="cc-stack cc-stack--tight" aria-labelledby="member-work">
      <h3 id="member-work" className="cc-section-title">
        Deliverable yang belum selesai ({items.length})
      </h3>
      {items.length === 0 ? (
        <p className="cc-ss-muted">Tidak ada.</p>
      ) : (
        <ul className="cc-list">
          {items.map((work) => (
            <li key={work.id} className="cc-list-row cc-client-row">
              <div className="cc-list-main">
                <p className="cc-list-title">{work.title}</p>
                <p className="cc-anywhere">
                  <Link href={`/projects/${work.projectId}`} className="cc-text-link">
                    {work.projectName}
                  </Link>
                  , {work.clientName}
                </p>
                <div className="cc-list-meta">
                  <DeliverableStatusBadge status={work.status} />
                  {work.projectStatus === 'jeda' ? <span>Proyek dijeda</span> : null}
                  {work.needsNewAssignee ? <span className="cc-due--late">perlu dipindahkan</span> : null}
                  <Due date={work.dueOn} today={today} />
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <LimitNote reached={limitReached} count={items.length} />
    </section>
  );
}
