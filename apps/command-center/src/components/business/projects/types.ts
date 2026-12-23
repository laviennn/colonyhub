import type { Assignee, MoneyView, ProjectDetail } from '@colonyhub/db';
import type { AsJson } from '../proposals/types';

/** What this user may do, decided on the server. The API checks it again. */
export type ProjectAccess = {
  create: boolean;
  edit: boolean;
  /** Sends results to the client and manages their links. */
  publish: boolean;
  delete: boolean;
  /** `finance:view`: sees and changes the amounts of milestones. */
  money: boolean;
};

/** Without `finance:view` no milestone has the field `amount`. */
export type ProjectView = AsJson<MoneyView<ProjectDetail>>;
export type DeliverableView = ProjectView['deliverables']['items'][number];
export type DeliverableLinkView = DeliverableView['links'][number];
export type MilestoneView = ProjectView['milestones']['items'][number];
export type ReviewPointView = ProjectView['reviewPoints']['items'][number];
export type ProjectLinkView = ProjectView['links']['items'][number];
export type CycleView = ProjectView['cycles']['items'][number];
export type { Assignee };
