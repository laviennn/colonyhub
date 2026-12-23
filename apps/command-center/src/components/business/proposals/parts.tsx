import Link from 'next/link';
import { formatRupiah, MODEL_UNITS, UNIT_SLUGS, type Model, type ProposalStatus } from '@colonyhub/content/business';
import { Choices, formatDate, LOCALE_LABELS, optionsOf, UNIT_LABELS } from '../shared';
import { MODEL_LABELS, PROPOSAL_STATUS_LABELS } from './labels';
import type { ProposalItem } from './types';

const STATUS_BADGES: Record<ProposalStatus, string> = {
  draft: '',
  terkirim: 'cc-badge--contacted',
  disetujui: 'cc-badge--published',
  ditolak: 'cc-badge--closed',
  revisi: 'cc-badge--new',
  kedaluwarsa: 'cc-badge--archived',
  dibatalkan: 'cc-badge--closed',
};

export const ProposalStatusBadge = ({ status }: { status: ProposalStatus }) => (
  <span className={`cc-badge ${STATUS_BADGES[status]}`}>{PROPOSAL_STATUS_LABELS[status]}</span>
);

export function ProposalRow({ item, showClient }: { item: ProposalItem; showClient: boolean }) {
  const { onceTotal, monthlyTotal } = item;
  return (
    <li className="cc-list-row cc-client-row">
      <div className="cc-list-main">
        <Link href={`/proposals/${item.id}`} className="cc-list-title cc-row-link">
          {item.title}
        </Link>
        {showClient ? <p className="cc-client-contact">{item.clientName}</p> : null}
        <p className="cc-list-meta">
          <ProposalStatusBadge status={item.status} />
          <span>{item.number ?? 'Belum bernomor'}</span>
          <span>Model {MODEL_LABELS[item.model]}</span>
          {item.validUntil ? <span>Berlaku sampai {formatDate(item.validUntil)}</span> : null}
        </p>
      </div>
      <p className="cc-proposal-sum">
        <span>{formatRupiah(onceTotal)}</span>
        {monthlyTotal > 0 ? <span>+ {formatRupiah(monthlyTotal)} per bulan</span> : null}
      </p>
    </li>
  );
}

export type Basis = { model: string; units: string[]; locale: string };

const isSameChoice = (units: readonly string[], others: readonly string[]) =>
  units.length === others.length && units.every((unit) => others.includes(unit));

/** Another model brings its own units, unless someone chose the units by hand. */
function withModel(basis: Basis, model: string): Basis {
  const isUntouched = isSameChoice(basis.units, MODEL_UNITS[basis.model as Model]);
  return { ...basis, model, units: isUntouched ? [...MODEL_UNITS[model as Model]] : basis.units };
}

/** Model, units and language, on which the scope of a proposal is built. */
export function BasisFields({
  value,
  onChange,
  autoFocus,
}: {
  value: Basis;
  onChange: (value: Basis) => void;
  autoFocus?: boolean;
}) {
  return (
    <>
      <Choices
        legend="Model"
        options={optionsOf(MODEL_LABELS)}
        value={value.model}
        control={{ 'data-autofocus': autoFocus || undefined, 'data-field': 'model' }}
        onChange={(model) => onChange(withModel(value, model))}
      />
      <Choices
        legend="Unit"
        options={optionsOf(UNIT_LABELS)}
        value={value.units}
        control={{ 'data-field': 'units' }}
        onChange={(units) => onChange({ ...value, units: UNIT_SLUGS.filter((unit) => units.includes(unit)) })}
      />
      <Choices
        legend="Bahasa proposal"
        options={optionsOf(LOCALE_LABELS)}
        value={value.locale}
        control={{ 'data-field': 'locale' }}
        onChange={(locale) => onChange({ ...value, locale })}
      />
    </>
  );
}
