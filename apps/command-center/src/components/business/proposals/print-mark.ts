import type { ProposalStatus, ReviewDecision } from '@colonyhub/content/business';

/** Why a printed version is no longer valid. */
export type PrintMark = 'dibatalkan' | 'diganti' | 'ditolak' | 'kedaluwarsa';

/**
 * What has to be on the document, or null for one that is valid. The answer and the last day belong to
 * the version. The status alone is not enough: it changes when a new draft is started, and it only
 * says that a proposal has lapsed after the daily job has run.
 */
export function printMark(
  proposal: { status: ProposalStatus; currentVersion: number },
  version: { versionNo: number; decision: ReviewDecision | null; expiresAt: Date },
  now: Date,
): PrintMark | null {
  if (proposal.status === 'dibatalkan') return 'dibatalkan';
  if (version.versionNo < proposal.currentVersion) return 'diganti';
  if (version.decision === 'setuju') return null;
  if (version.decision === 'tolak') return 'ditolak';
  return proposal.status === 'kedaluwarsa' || now > version.expiresAt ? 'kedaluwarsa' : null;
}
