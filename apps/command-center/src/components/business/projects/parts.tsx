import type { DeliverableStatus, IsoDate, ProjectStatus } from '@colonyhub/content/business';
import { dueState } from '../shared';
import { DELIVERABLE_STATUS_LABELS, PROJECT_STATUS_LABELS } from './labels';

const PROJECT_BADGES: Record<ProjectStatus, string> = {
  berjalan: 'cc-badge--contacted',
  jeda: 'cc-badge--new',
  selesai: 'cc-badge--published',
  batal: 'cc-badge--closed',
};

export const ProjectStatusBadge = ({ status }: { status: ProjectStatus }) => (
  <span className={`cc-badge ${PROJECT_BADGES[status]}`}>{PROJECT_STATUS_LABELS[status]}</span>
);

const DELIVERABLE_BADGES: Record<DeliverableStatus, string> = {
  belum: '',
  dikerjakan: 'cc-badge--contacted',
  review: 'cc-badge--new',
  selesai: 'cc-badge--published',
};

export const DeliverableStatusBadge = ({ status }: { status: DeliverableStatus }) => (
  <span className={`cc-badge ${DELIVERABLE_BADGES[status]}`}>{DELIVERABLE_STATUS_LABELS[status]}</span>
);

/** When something is due, in words. Without a date `empty`, or nothing. */
export function Due({ date, today, empty }: { date: IsoDate | null; today: IsoDate; empty?: string }) {
  const { state, text } = dueState(date, today);
  if (state === 'none') return empty ? <span>{empty}</span> : null;
  return <span className={`cc-due cc-due--${state}`}>{state === 'late' ? text : `Tenggat ${text}`}</span>;
}
