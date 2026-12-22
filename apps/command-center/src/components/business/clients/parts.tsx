import type { ClientStage, LeadStage } from '@colonyhub/content/business';
import { dueState, mailtoHref, whatsappHref } from '../shared';
import { CLIENT_STAGE_LABELS, LEAD_STAGE_LABELS } from './labels';

const LEAD_BADGES: Record<LeadStage, string> = {
  baru: 'cc-badge--new',
  dihubungi: 'cc-badge--contacted',
  konsultasi: 'cc-badge--contacted',
  proposal: 'cc-badge--contacted',
  menang: 'cc-badge--published',
  kalah: 'cc-badge--closed',
};

export const LeadStageBadge = ({ stage }: { stage: LeadStage }) => (
  <span className={`cc-badge ${LEAD_BADGES[stage]}`}>{LEAD_STAGE_LABELS[stage]}</span>
);

const CLIENT_BADGES: Record<ClientStage, string> = {
  prospek: 'cc-badge--contacted',
  klien: 'cc-badge--published',
  arsip: 'cc-badge--archived',
};

export const ClientStageBadge = ({ stage }: { stage: ClientStage }) => (
  <span className={`cc-badge ${CLIENT_BADGES[stage]}`}>{CLIENT_STAGE_LABELS[stage]}</span>
);

/** Ordinary links: colonyhub sends nothing by itself. `name` says whose they are to a screen reader. */
export function ContactLinks({
  contact,
  name,
}: {
  contact: { email: string | null; whatsappDigits: string | null };
  name: string;
}) {
  const whatsapp = whatsappHref(contact.whatsappDigits);
  const mail = mailtoHref(contact.email);
  if (!whatsapp && !mail) return null;
  return (
    <div className="cc-actions">
      {whatsapp ? (
        <a className="cc-btn cc-btn--ghost" href={whatsapp} target="_blank" rel="noreferrer">
          WhatsApp<span className="cc-sr"> {name} (tab baru)</span>
        </a>
      ) : null}
      {mail ? (
        <a className="cc-btn cc-btn--ghost" href={mail}>
          Email<span className="cc-sr"> {name}</span>
        </a>
      ) : null}
    </div>
  );
}

export function FollowUp({ date, today }: { date: string | null; today: string }) {
  const { state, text } = dueState(date, today);
  const isPlanned = state === 'today' || state === 'later';
  return (
    <span className={`cc-due cc-due--${state}`}>
      {state === 'none' ? 'Belum ada tindak lanjut' : isPlanned ? `Tindak lanjut ${text}` : text}
    </span>
  );
}
