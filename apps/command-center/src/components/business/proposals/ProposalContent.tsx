import { formatRupiah, monthlyDuration, ON_APPROVAL, UNIT_SLUGS, type ProposalDraft } from '@colonyhub/content/business';
import { EmptyState, Fact, formatDate, LOCALE_LABELS, UNIT_LABELS } from '../shared';
import { moneyOfDraft } from './draft-form';
import { BILLING_LABELS, KIND_LABELS, MODEL_LABELS } from './labels';
import { PLACES } from './problems';
import { TotalsCard } from './TotalsCard';

const NO_TEXT = '(belum diisi)';

/** The content of a proposal, to read. */
export function ProposalContent({
  draft,
  validUntil,
  leadTitle,
}: {
  draft: ProposalDraft;
  validUntil: string | null;
  /** Only for people who may see clients. */
  leadTitle?: string;
}) {
  const { monthly } = draft;
  const milestoneOf = (id: string) => draft.milestones.find((milestone) => milestone.id === id)?.title || 'milestone';
  return (
    <div className="cc-proposal">
      <div className="cc-stack">
        <Section part="summary" title="Ringkasan">
          <dl className="cc-facts cc-facts--wide">
            <Fact term="Model">{MODEL_LABELS[draft.model]}</Fact>
            <Fact term="Unit">{draft.units.map((unit) => UNIT_LABELS[unit]).join(', ')}</Fact>
            <Fact term="Bahasa">{LOCALE_LABELS[draft.locale]}</Fact>
            <Fact term="Berlaku sampai">{validUntil ? formatDate(validUntil) : null}</Fact>
            {leadTitle ? <Fact term="Prospek">{leadTitle}</Fact> : null}
          </dl>
          {draft.summary ? <p className="cc-multiline">{draft.summary}</p> : null}
        </Section>
        <Section part="scope">
          {draft.scope.length === 0 ? <EmptyState>Belum ada cakupan.</EmptyState> : null}
          {UNIT_SLUGS.filter((unit) => draft.scope.some((row) => row.unit === unit)).map((unit) => (
            <div key={unit}>
              <h3 className="cc-section-title">{UNIT_LABELS[unit]}</h3>
              <Bullets rows={draft.scope.filter((row) => row.unit === unit)} />
            </div>
          ))}
        </Section>
        {draft.exclusions.length > 0 ? (
          <Section part="exclusions">
            <Bullets rows={draft.exclusions} />
          </Section>
        ) : null}
        <Section part="lines">
          {draft.lines.length === 0 ? <EmptyState>Belum ada harga.</EmptyState> : null}
          <ul className="cc-price-rows">
            {draft.lines.map((row) => (
              <li key={row.id}>
                <div>
                  <p>{row.description || NO_TEXT}</p>
                  <p className="cc-list-meta">
                    {[row.unit && UNIT_LABELS[row.unit], KIND_LABELS[row.kind], BILLING_LABELS[row.billing]]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                </div>
                <strong>{formatRupiah(row.amount)}</strong>
              </li>
            ))}
          </ul>
        </Section>
        {draft.milestones.length > 0 ? (
          <Section part="milestones">
            <ul className="cc-price-rows">
              {draft.milestones.map((row) => (
                <li key={row.id}>
                  <p>{row.title || NO_TEXT}</p>
                  <span>{row.dueOn ? formatDate(row.dueOn) : 'Tanpa tanggal'}</span>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
        {draft.installments.length > 0 ? (
          <Section part="installments">
            <ul className="cc-price-rows">
              {draft.installments.map((row) => (
                <li key={row.id}>
                  <div>
                    <p>{row.label || NO_TEXT}</p>
                    <p className="cc-list-meta">
                      {row.milestoneId
                        ? `Saat ${milestoneOf(row.milestoneId)} selesai`
                        : row.dueOn
                          ? formatDate(row.dueOn)
                          : ON_APPROVAL.id}
                    </p>
                  </div>
                  <strong>{formatRupiah(row.amount)}</strong>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
        {monthly ? (
          <Section part="monthly">
            <dl className="cc-facts cc-facts--wide">
              <Fact term="Mulai">{monthly.startsOn ? formatDate(monthly.startsOn) : ON_APPROVAL.id}</Fact>
              <Fact term="Lama">{monthlyDuration(monthly.months, 'id')}</Fact>
              <Fact term="Ditagih tiap tanggal">{monthly.issueDay}</Fact>
            </dl>
          </Section>
        ) : null}
        {draft.assumptions ? (
          <Section part="assumptions">
            <p className="cc-multiline">{draft.assumptions}</p>
          </Section>
        ) : null}
      </div>
      <aside className="cc-proposal-side">
        <TotalsCard money={moneyOfDraft(draft)} />
      </aside>
    </div>
  );
}

function Section({ part, title = PLACES[part], children }: { part: string; title?: string; children: React.ReactNode }) {
  return (
    <section className="cc-card cc-stack" aria-labelledby={`proposal-${part}`}>
      <h2 id={`proposal-${part}`} className="cc-card-title">
        {title}
      </h2>
      {children}
    </section>
  );
}

const Bullets = ({ rows }: { rows: { id: string; text: string }[] }) => (
  <ul className="cc-bullets">
    {rows.map(({ id, text }) => (
      <li key={id} className="cc-anywhere">
        {text || NO_TEXT}
      </li>
    ))}
  </ul>
);
