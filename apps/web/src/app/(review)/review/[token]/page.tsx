import { notFound } from 'next/navigation';
import { BothLanguages } from '@/components/review/BothLanguages';
import { CLOSED_COPY } from '@/components/review/copy';
import { ProposalReview } from '@/components/review/ProposalReview';
import { readReview } from '@/lib/review';

export default async function ReviewPage({ params }: { params: Promise<{ token: string }> }) {
  const review = await readReview((await params).token);
  if (review.status !== 'open') {
    // The page of a 404 is only drawn once its script runs. A closed link is what a client can really run
    // into, so it is answered here, in full and in the same words.
    if (review.status === 'closed') return <BothLanguages copy={CLOSED_COPY} />;
    if (review.status === 'unknown') notFound();
    // Shown by error.tsx. The cause is logged where it happened.
    throw new Error('The document could not be read.');
  }
  const { locale, answers, isFirstVisit, document } = review;
  return (
    <ProposalReview snapshot={document.snapshot} locale={locale} answers={answers} isFirstVisit={isFirstVisit} />
  );
}
