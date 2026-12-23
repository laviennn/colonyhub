'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { isClosedLeadStage } from '@colonyhub/content/business';
import type { Person } from '@colonyhub/db';
import { Fact, formatDate, LoadingState, RefusalAlert, SOURCE_LABELS, UNIT_LABELS, useReading } from '../shared';
import { CHANNEL_LABELS, LEAD_STAGE_LABELS } from './labels';
import { ActivityForm, FollowUpForm, LeadForm, MoveLeadForm } from './LeadForms';
import { ownerName } from './owners';
import { ContactLinks, FollowUp, LeadStageBadge } from './parts';
import type { ClientAccess, LeadView } from './types';

type Mode = 'read' | 'move' | 'edit' | 'activity' | 'followUp';

/** Everything about one lead, for a side panel. It reads the lead itself, so any page can open it. */
export function LeadDetail({
  leadId,
  people,
  today,
  access,
  linkToClient = false,
}: {
  leadId: string;
  people: Person[];
  today: string;
  access: ClientAccess;
  linkToClient?: boolean;
}) {
  const { data: lead, loading, error, reload } = useReading<LeadView>(`/api/business/leads/${leadId}`);
  const [mode, setMode] = useState<Mode>('read');
  const [saved, setSaved] = useState('');
  const message = useRef<HTMLParagraphElement>(null);
  const top = useRef<HTMLDivElement>(null);

  // The form that had the focus is gone after a save.
  useEffect(() => {
    if (saved) message.current?.focus();
  }, [saved]);

  if (!lead) {
    return error ? <RefusalAlert refusal={error} onRetry={reload} /> : <LoadingState text="Memuat prospek…" />;
  }

  // Until the lead is read again after a save, its revision is the old one and would look like a conflict.
  const start = (next: Mode) => {
    if (!loading) open(next);
  };
  const open = (next: Mode) => {
    setSaved('');
    setMode(next);
  };
  const finish = (text: string, next: Mode = 'read') => {
    setMode(next);
    setSaved(text);
    reload();
  };
  const cancel = () => {
    open('read');
    top.current?.focus();
  };
  const isClosed = isClosedLeadStage(lead.stage);

  return (
    <div className="cc-stack">
      {/* Next to an open form, never instead of it: what was typed there has to stay. */}
      {error ? (
        <RefusalAlert
          refusal={{ ...error, message: `Data terbaru prospek ini belum termuat. ${error.message}` }}
          onRetry={reload}
        />
      ) : null}
      <div ref={top} tabIndex={-1} className="cc-lead-top">
        <p className="cc-lead-title">{lead.title}</p>
        <div className="cc-list-meta">
          <LeadStageBadge stage={lead.stage} />
          {isClosed ? null : <FollowUp date={lead.nextActionOn} today={today} />}
        </div>
        {lead.contact ? <ContactLinks contact={lead.contact} name={lead.clientName} /> : null}
        {/* Not next to a form, because leaving the page would drop what was typed in it. */}
        {linkToClient && mode === 'read' ? (
          <Link href={`/clients/${lead.clientId}`} className="cc-text-link">
            Buka data klien
          </Link>
        ) : null}
        {access.createProposal && mode === 'read' ? (
          <Link href={`/proposals/new?klien=${lead.clientId}&prospek=${lead.id}`} className="cc-text-link">
            Buat proposal
          </Link>
        ) : null}
      </div>

      <p ref={message} role="status" tabIndex={-1} className={saved ? 'cc-alert cc-alert--ok' : 'cc-sr'}>
        {saved}
      </p>

      {mode === 'move' ? (
        <MoveLeadForm
          lead={lead}
          onCancel={cancel}
          onSaved={({ stage }) => finish(`Dipindahkan ke ${LEAD_STAGE_LABELS[stage]}.`)}
        />
      ) : mode === 'edit' ? (
        <LeadForm lead={lead} people={people} onCancel={cancel} onSaved={() => finish('Perubahan tersimpan.')} />
      ) : mode === 'activity' ? (
        <ActivityForm
          lead={lead}
          onCancel={cancel}
          onSaved={() => finish('Aktivitas tersimpan.', access.edit && !isClosed ? 'followUp' : 'read')}
        />
      ) : mode === 'followUp' ? (
        <FollowUpForm lead={lead} onCancel={cancel} onSaved={() => finish('Tindak lanjut tersimpan.')} />
      ) : (
        <>
          {access.create || access.edit ? (
            <div className="cc-actions">
              {access.create ? (
                <button type="button" className="cc-btn cc-btn--navy" aria-disabled={loading} onClick={() => start('activity')}>
                  Catat aktivitas
                </button>
              ) : null}
              {access.edit ? (
                <>
                  <button type="button" className="cc-btn cc-btn--ghost" aria-disabled={loading} onClick={() => start('move')}>
                    Pindahkan
                  </button>
                  <button type="button" className="cc-btn cc-btn--ghost" aria-disabled={loading} onClick={() => start('edit')}>
                    Ubah
                  </button>
                </>
              ) : null}
            </div>
          ) : null}
          <dl className="cc-facts">
            {lead.lostReason ? <Fact term="Alasan kalah">{lead.lostReason}</Fact> : null}
            {isClosed ? null : (
              <Fact term="Tindak lanjut" empty="Belum ada">
                {[lead.nextAction, lead.nextActionOn && formatDate(lead.nextActionOn)].filter(Boolean).join(', ')}
              </Fact>
            )}
            <Fact term="Unit" empty="Belum tahu">
              {lead.units.map((unit) => UNIT_LABELS[unit]).join(', ')}
            </Fact>
            <Fact term="Sumber">
              {[SOURCE_LABELS[lead.source], lead.sourceDetail].filter(Boolean).join(': ')}
            </Fact>
            <Fact term="Masuk">{formatDate(lead.receivedOn)}</Fact>
            <Fact term="Penanggung jawab">{ownerName(people, lead.ownerId)}</Fact>
          </dl>
        </>
      )}

      <section aria-labelledby={`activities-${lead.id}`} className="cc-stack cc-stack--tight">
        <h3 id={`activities-${lead.id}`} className="cc-section-title">
          Aktivitas
        </h3>
        {lead.activities.length === 0 ? <p className="cc-ss-muted">Belum ada aktivitas.</p> : null}
        <ol className="cc-activities">
          {lead.activities.map((activity) => (
            <li key={activity.id}>
              <p className="cc-list-meta">
                {formatDate(activity.happenedOn)}, {CHANNEL_LABELS[activity.channel]}
                {people.some(({ id }) => id === activity.createdBy) ? `, ${ownerName(people, activity.createdBy)}` : ''}
              </p>
              <p className="cc-multiline">{activity.summary}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
