import type { RateUnit, TeamKind } from '@colonyhub/content/business';

export const TEAM_KIND_LABELS: Record<TeamKind, string> = { tim: 'Team', freelancer: 'Freelancer' };

export const RATE_UNIT_LABELS: Record<RateUnit, string> = { proyek: 'per project', bulan: 'per month', jam: 'per hour' };
