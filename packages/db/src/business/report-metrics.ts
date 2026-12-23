import { and, asc, between, count, eq, ne } from 'drizzle-orm';
import { clientPeriod, periodRange, shiftPeriod, type Period, type ReportMetric } from '@colonyhub/content/business';
import { getBusinessDb } from './runtime';
import { contentItems, kolCampaigns, kolPlacements } from './schema';

/* Numbers of other modules that a monthly report can start from. Each has its source, and none is an amount. */

export type MetricSource = (projectId: string, period: Period) => Promise<ReportMetric[]>;

async function publishedIn(projectId: string, period: Period): Promise<number> {
  const { start, end } = periodRange(period);
  const [found] = await getBusinessDb()
    .select({ items: count() })
    .from(contentItems)
    .where(
      and(eq(contentItems.projectId, projectId), eq(contentItems.status, 'tayang'), between(contentItems.plannedOn, start, end)),
    );
  return found?.items ?? 0;
}

/** How much content went out, next to the month before. */
export const publishedContent: MetricSource = async (projectId, period) => {
  const [now, before] = await Promise.all([publishedIn(projectId, period), publishedIn(projectId, shiftPeriod(period, -1))]);
  if (now === 0) return [];
  return [
    { label: 'Konten tayang', value: String(now), previous: String(before), source: `Kalender konten colonyhub, ${clientPeriod(period, 'id')}` },
  ];
};

/** What was recorded that month about the work of creators. Their names are left out: a report is for the client. */
export const creatorResults: MetricSource = async (projectId, period) => {
  const { start, end } = periodRange(period);
  const placements = await getBusinessDb()
    .select({ campaign: kolCampaigns.name, results: kolPlacements.results })
    .from(kolPlacements)
    .innerJoin(kolCampaigns, eq(kolCampaigns.id, kolPlacements.campaignId))
    .where(and(eq(kolCampaigns.projectId, projectId), ne(kolPlacements.status, 'batal')))
    .orderBy(asc(kolPlacements.createdAt), asc(kolPlacements.id));
  return placements.flatMap(({ campaign, results }) =>
    results
      .filter(({ recordedOn }) => recordedOn >= start && recordedOn <= end)
      .map(({ metric, value, source }) => ({ label: `${metric}, ${campaign}`.slice(0, 120).trim(), value, previous: null, source })),
  );
};
