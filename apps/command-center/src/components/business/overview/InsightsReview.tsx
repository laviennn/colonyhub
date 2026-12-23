import Link from 'next/link';
import type { listAllCmsArticles } from '@colonyhub/db';
import { LongList } from './LongList';

type Article = Awaited<ReturnType<typeof listAllCmsArticles>>[number];

/** The Insights part of the old overview, for whoever may see articles. */
export function InsightsReview({ articles, canCreate }: { articles: Article[]; canCreate: boolean }) {
  const count = (status: Article['status']) => articles.filter((article) => article.status === status).length;
  const waiting = articles.filter(({ status }) => status === 'review');
  return (
    <section className="cc-card cc-stack" aria-labelledby="insights-review">
      <div className="cc-section-head">
        <h2 id="insights-review" className="cc-card-title">
          Insights waiting for review ({waiting.length})
        </h2>
        <div className="cc-actions">
          <Link href="/articles" className="cc-btn cc-btn--ghost">
            All articles
          </Link>
          {canCreate ? (
            <Link href="/articles/new" className="cc-btn cc-btn--navy">
              + New article
            </Link>
          ) : null}
        </div>
      </div>
      <p className="cc-ss-muted">
        {count('published')} published, {count('draft')} draft
      </p>
      <LongList
        about="Insights waiting for review"
        rows={waiting.map((article) => ({
          key: article.id,
          row: (
            <Link href={`/articles/${article.id}`} prefetch={false} className="cc-list-row cc-today-row">
              <span className="cc-list-main">
                <span className="cc-list-title" lang={article.locale}>
                  {article.title}
                </span>
                <span className="cc-today-client">
                  {article.locale.toUpperCase()} · /insights/{article.slug}
                </span>
              </span>
            </Link>
          ),
        }))}
      />
    </section>
  );
}
