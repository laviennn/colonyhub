import { notFound } from 'next/navigation';
import { BothLanguages } from '@/components/review/BothLanguages';
import { CLOSED_COPY } from '@/components/review/copy';
import { ContentReview } from '@/components/review/ContentReview';
import { DeliverableReview } from '@/components/review/DeliverableReview';
import { PortfolioReview } from '@/components/review/PortfolioReview';
import { ProposalReview } from '@/components/review/ProposalReview';
import { ReportView } from '@/components/review/ReportView';
import { TestimonialForm } from '@/components/review/TestimonialForm';
import { getPublicSettings } from '@/lib/public-settings';
import { readReview } from '@/lib/review';

export default async function ReviewPage({ params }: { params: Promise<{ token: string }> }) {
  const review = await readReview((await params).token);
  if (review.status !== 'open') {
    if (review.status === 'off') notFound();
    // Not a 404, also when the link does not exist: Next draws that page only once its script runs, and a
    // client with an old link has to be able to read this.
    if (review.status === 'closed') return <BothLanguages copy={CLOSED_COPY} />;
    // Shown by error.tsx. The cause is logged where it happened.
    throw new Error('The document could not be read.');
  }
  const { document, locale, answers, isFirstVisit } = review;
  const shared = { locale, answers, isFirstVisit };
  switch (document.kind) {
    case 'proposal':
      return <ProposalReview snapshot={document.snapshot} {...shared} />;
    case 'deliverable':
      return <DeliverableReview snapshot={document.snapshot} until={document.until} {...shared} />;
    case 'content':
      return <ContentReview snapshot={document.snapshot} until={document.until} openRefs={document.openRefs} {...shared} />;
    case 'portfolio':
      return <PortfolioReview snapshot={document.snapshot} until={document.until} {...shared} />;
    case 'testimonial':
      return (
        <TestimonialForm
          snapshot={document.snapshot}
          until={document.until}
          email={(await getPublicSettings()).contact.email}
          {...shared}
        />
      );
    case 'report':
      return (
        <ReportView snapshot={document.snapshot} until={document.until} locale={locale} isFirstVisit={isFirstVisit} />
      );
  }
}
