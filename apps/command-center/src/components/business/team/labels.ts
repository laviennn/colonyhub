import type { RateUnit, TeamKind } from '@colonyhub/content/business';

export const TEAM_KIND_LABELS: Record<TeamKind, string> = { tim: 'Tim', freelancer: 'Freelancer' };

export const RATE_UNIT_LABELS: Record<RateUnit, string> = { proyek: 'per proyek', bulan: 'per bulan', jam: 'per jam' };
