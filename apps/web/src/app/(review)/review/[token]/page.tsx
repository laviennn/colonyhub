import { notFound } from 'next/navigation';
import { BothLanguages } from '@/components/review/BothLanguages';
import { CLOSED_COPY } from '@/components/review/copy';
import { ProposalReview } from '@/components/review/ProposalReview';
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
  const { locale, answers, isFirstVisit, document } = review;
  return (
    <ProposalReview snapshot={document.snapshot} locale={locale} answers={answers} isFirstVisit={isFirstVisit} />
  );
}
