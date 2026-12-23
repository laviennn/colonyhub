'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { plural, formatRupiah, formatWhatsappDisplay } from '@colonyhub/content/business';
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
        <h1>Team</h1>
        {access.create ? (
          <button type="button" className="cc-btn cc-btn--lime" onClick={() => setIsAdding(true)}>
            + Add member
          </button>
        ) : null}
      </div>
      <section className="cc-card cc-stack" aria-labelledby="team-load">
        <h2 id="team-load" className="cc-card-title">
          Members and workload
        </h2>
        {items.length === 0 ? (
          <EmptyState>No team members yet.</EmptyState>
        ) : (
          <ul className="cc-list">
            {items.map((row) => (
              <li key={row.member.id} className="cc-list-row cc-client-row">
                <div className="cc-list-main">
                  <p className="cc-list-title">{row.member.name}</p>
                  <p className="cc-list-meta">
                    <span>{TEAM_KIND_LABELS[row.member.kind]}</span>
                    <span>{row.member.units.map((unit) => UNIT_LABELS[unit]).join(', ') || 'No units yet'}</span>
                    {row.member.status === 'nonaktif' ? <span className="cc-badge cc-badge--archived">Inactive</span> : null}
                  </p>
                </div>
                <Load row={row} />
                <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setOpenedId(row.member.id)}>
                  Open<span className="cc-sr"> {row.member.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <LimitNote reached={limitReached} count={items.length} />
      </section>

      <SidePanel open={isAdding} onClose={() => setIsAdding(false)} title="Add member">
        <TeamMemberForm
          canLinkAccount={access.edit}
          canSeeMoney={access.money}
          onCancel={() => setIsAdding(false)}
          onSaved={() => {
            setIsAdding(false);
            notify('Team member saved.');
          }}
        />
      </SidePanel>
      <SidePanel open={openedId !== null} onClose={() => setOpenedId(null)} title={opened?.member.name ?? 'Team members'}>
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
            <span className="cc-due--late">{plural(active, 'deliverable')} to reassign</span>
          ) : (
            'No active work'
          )
        ) : (
          <>
            <strong>
              {active} of {member.maxActive}
            </strong>{' '}
            active, {LOAD_LABELS[state]}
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
          {dueThisWeek > 0 ? <span>{dueThisWeek} due this week</span> : null}
          {overdue > 0 ? <span className="cc-due--late">{overdue} overdue</span> : null}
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
    return error ? <RefusalAlert refusal={error} onRetry={reload} /> : <LoadingState text="Loading team members…" />;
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
    if (answer?.ok) finish('This member is active again.');
    else if (answer) setRefusal(answer);
  };

  if (isEditing) {
    return (
      <TeamMemberForm
        member={member}
        canLinkAccount={access.edit}
        canSeeMoney={access.money}
        onCancel={() => setIsEditing(false)}
        onSaved={() => finish('Changes saved.')}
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
      {isGone ? <p className="cc-alert">This member is inactive, so they cannot get new work.</p> : null}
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
              Edit
            </button>
          ) : null}
          {access.edit && isGone ? (
            <button type="button" className="cc-btn cc-btn--ghost" aria-disabled={isWaiting} onClick={takeBack}>
              Reactivate
            </button>
          ) : null}
          {access.delete && !isGone ? (
            <button
              type="button"
              className="cc-btn cc-btn--danger"
              aria-disabled={isWaiting}
              onClick={() => (isWaiting ? undefined : setIsStopping(true))}
            >
              Deactivate
            </button>
          ) : null}
        </div>
      ) : null}
      <dl className="cc-facts">
        <Fact term="Type">{TEAM_KIND_LABELS[member.kind]}</Fact>
        <Fact term="Units">{member.units.map((unit) => UNIT_LABELS[unit]).join(', ')}</Fact>
        <Fact term="WhatsApp">{member.whatsappDigits ? formatWhatsappDisplay(member.whatsappDigits) : null}</Fact>
        <Fact term="Email">{member.email}</Fact>
        {access.money ? (
          <Fact term="Rates">
            {typeof member.defaultRate === 'number' && member.rateUnit
              ? `${formatRupiah(member.defaultRate)} ${RATE_UNIT_LABELS[member.rateUnit]}`
              : null}
          </Fact>
        ) : null}
      </dl>
      {work ? <WorkList items={work.items} limitReached={work.limitReached} today={today} /> : null}

      <ConfirmDialog
        open={isStopping}
        title="Deactivate member"
        submitLabel="Deactivate"
        isDanger
        mutation={{
          method: 'POST',
          url: `/api/business/team/${memberId}/deactivate`,
          body: { expectedRevision: member.revision },
        }}
        onClose={() => setIsStopping(false)}
        onDone={() => finish('This member is inactive.')}
      >
        <p>
          {member.name} cannot get new work. Existing work stays under their name until it is reassigned.
        </p>
        <p>Their Command Center account is not closed by this. That is done in Settings.</p>
      </ConfirmDialog>
    </div>
  );
}

function WorkList({ items, limitReached, today }: { items: MemberWork[]; limitReached: boolean; today: string }) {
  return (
    <section className="cc-stack cc-stack--tight" aria-labelledby="member-work">
      <h3 id="member-work" className="cc-section-title">
        Unfinished deliverables ({items.length})
      </h3>
      {items.length === 0 ? (
        <p className="cc-ss-muted">None.</p>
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
                  {work.projectStatus === 'jeda' ? <span>Project paused</span> : null}
                  {work.needsNewAssignee ? <span className="cc-due--late">needs to be reassigned</span> : null}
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
