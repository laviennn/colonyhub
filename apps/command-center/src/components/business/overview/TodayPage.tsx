import type { ReactNode } from 'react';
import { periodOf, todayJakarta } from '@colonyhub/content/business';
import {
  countRunningProjects,
  errorName,
  getFinanceSummary,
  hasAttentionItems,
  hasClientAnswers,
  hasMenuPermission,
  listAllCmsArticles,
  listAttentionItems,
  listClientAnswers,
  type MenuKey,
  type UserRecord,
} from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { QuickLeadButton } from '../clients/ClientsHead';
import { KpiCards } from '../finance/KpiCards';
import { readFinanceParams } from '../finance/params';
import { BusinessScreen } from '../shared/BusinessScreen';
import { AttentionList } from './AttentionList';
import { ClientAnswers } from './ClientAnswers';
import { InsightsReview } from './InsightsReview';
import { ProjectPulse } from './ProjectPulse';
import { RetrySection } from './RetrySection';

const ANSWER_DAYS = 7;
const longDay = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** One part of the page: null when this person may not see it, a retry when it cannot be read. */
async function part<T>(title: string, isAllowed: boolean, read: () => Promise<T>, show: (value: T) => ReactNode) {
  if (!isAllowed) return null;
  try {
    return show(await read());
  } catch (error) {
    console.error(`[overview] ${JSON.stringify({ part: title, name: errorName(error) })}`);
    return <RetrySection title={title} />;
  }
}

/**
 * The overview while the business Command Center is on: what needs this person today. Every part checks
 * its own permission before anything is read, so a new module adds one `part` here.
 */
export async function TodayPage({ user }: { user: UserRecord }) {
  const now = new Date();
  const today = todayJakarta(now);
  const canSee = (menu: MenuKey) => hasMenuPermission(user, menu, 'view');
  // The menu shows this number too.
  let waitingArticles = 0;

  const [finance, attention, answers, projects, insights] = await Promise.all([
    part(
      'This month at a glance',
      canSee('finance'),
      () => getFinanceSummary(periodOf(today), today),
      (summary) => <KpiCards summary={summary} params={readFinanceParams({}, periodOf(today))} />,
    ),
    part(
      'Needs attention',
      hasAttentionItems(user),
      () => listAttentionItems({ today, now, subject: user }),
      (items) => <AttentionList items={items} today={today} />,
    ),
    part(
      'Client answers',
      hasClientAnswers(user),
      () => listClientAnswers({ sinceDays: ANSWER_DAYS, now, subject: user }),
      (found) => <ClientAnswers answers={found} sinceDays={ANSWER_DAYS} />,
    ),
    part('Running projects', canSee('projects'), countRunningProjects, (counts) => <ProjectPulse counts={counts} />),
    part('Insights', canSee('insights'), listAllCmsArticles, (articles) => {
      waitingArticles = articles.filter(({ status }) => status === 'review').length;
      return <InsightsReview articles={articles} canCreate={hasMenuPermission(user, 'insights', 'create')} />;
    }),
  ]);
  const hasSide = Boolean(answers || projects);

  return (
    <AppShell user={user} reviewArticleCount={waitingArticles}>
      <BusinessScreen>
        <div className="cc-page-head">
          <h1>{longDay.format(new Date(`${today}T00:00:00Z`))}</h1>
          {hasMenuPermission(user, 'clients', 'create') ? <QuickLeadButton /> : null}
        </div>
        {finance}
        {attention || hasSide ? (
          <div className={`cc-today${attention && hasSide ? ' cc-today--pair' : ''}`}>
            {attention}
            {hasSide ? (
              <div className="cc-biz">
                {answers}
                {projects}
              </div>
            ) : null}
          </div>
        ) : null}
        {insights}
        {finance || attention || hasSide || insights ? null : (
          <p className="cc-ss-muted">Choose a menu to start working.</p>
        )}
      </BusinessScreen>
    </AppShell>
  );
}
