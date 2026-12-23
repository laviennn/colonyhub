import type { LimitedList, MemberWork, MoneyView, TeamMemberLoad } from '@colonyhub/db';
import type { AsJson } from '../proposals/types';

/** What this user may do, decided on the server. The API checks it again. */
export type TeamAccess = {
  create: boolean;
  edit: boolean;
  /** Deactivates people. */
  delete: boolean;
  /** `finance:view`: sees and changes rates. */
  money: boolean;
};

/** Without `finance:view` a member has no `defaultRate` and no `rateUnit`. */
export type MemberRow = AsJson<MoneyView<TeamMemberLoad>>;
export type MemberView = MemberRow['member'];
/** `work` is null for someone who may not see projects. */
export type MemberDetail = MemberRow & { work: LimitedList<MemberWork> | null };
