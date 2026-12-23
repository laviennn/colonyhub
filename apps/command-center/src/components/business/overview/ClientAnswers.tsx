import Link from 'next/link';
import type { ClientAnswer, ReviewDecision, ReviewKind } from '@colonyhub/content/business';
import { formatMoment } from '../shared/dates';
import { EmptyState } from '../shared/states';
import { LongList } from './LongList';

const KIND_NAMES: Record<ReviewKind, string> = {
  proposal: 'proposal',
  deliverable: 'deliverable',
  content: 'konten',
  report: 'laporan',
  portfolio: 'portofolio',
  testimonial: 'testimoni',
};
const VERBS: Record<ReviewDecision, string> = { setuju: 'menyetujui', revisi: 'meminta revisi', tolak: 'menolak' };
const MARKS: Record<ReviewDecision, string> = { setuju: '✓', revisi: '↺', tolak: '×' };

/** Toko Contoh meminta revisi 2 konten */
export const answerText = ({ clientName, kind, decision, count }: Omit<ClientAnswer, 'decidedAt' | 'href'>): string =>
  `${clientName} ${VERBS[decision]} ${count > 1 ? `${count} ` : ''}${KIND_NAMES[kind]}`;

export function ClientAnswers({ answers, sinceDays }: { answers: ClientAnswer[]; sinceDays: number }) {
  return (
    <section className="cc-card cc-stack" aria-labelledby="client-answers">
      <h2 id="client-answers" className="cc-card-title">
        Jawaban klien
      </h2>
      {answers.length === 0 ? <EmptyState>Belum ada jawaban dalam {sinceDays} hari terakhir.</EmptyState> : null}
      <LongList
        about="Jawaban klien"
        rows={answers.map((answer) => ({
          key: `${answer.href} ${answer.decision} ${answer.decidedAt}`,
          row: (
            <Link href={answer.href} prefetch={false} className="cc-list-row cc-today-row">
              <span className="cc-list-main">
                <span className="cc-list-title">
                  <span aria-hidden="true">{MARKS[answer.decision]} </span>
                  {answerText(answer)}
                </span>
                <span className="cc-today-client">{formatMoment(answer.decidedAt)}</span>
              </span>
            </Link>
          ),
        }))}
      />
    </section>
  );
}
