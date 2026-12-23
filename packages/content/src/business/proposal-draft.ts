import type { Locale } from '../locales';
import { SERVICE_DETAILS } from '../service-details';
import { UNIT_SLUGS, type Model, type UnitSlug } from './common';
import { withoutHandledExclusions, type ProposalDraft } from './proposals';
import { randomUuid } from './uuid';

/*
 * Needs the texts of all service pages (11 kB compressed), so it has a file of its own. Only a screen
 * that calls it downloads them, thanks to `sideEffects: false` in package.json.
 */

/** A first draft with the scope that the site publishes for these units. Prices are never suggested. */
export function buildProposalDraft({
  title,
  model,
  units,
  locale,
}: {
  title: string;
  model: Model;
  units: UnitSlug[];
  locale: Locale;
}): ProposalDraft {
  const chosen = UNIT_SLUGS.filter((unit) => units.includes(unit));
  const services = chosen.map((unit) => {
    const service = SERVICE_DETAILS.find(({ slug }) => slug === unit);
    if (!service) throw new Error(`The site has no service page for ${unit}.`);
    return { unit, deliverables: service.deliverables[locale], exclusions: service.exclusions[locale] };
  });
  const exclusions = [...new Set(services.flatMap((service) => service.exclusions))];
  return {
    title,
    model,
    locale,
    units: chosen,
    summary: '',
    scope: services.flatMap(({ unit, deliverables }) => deliverables.map((text) => ({ id: randomUuid(), unit, text }))),
    exclusions: withoutHandledExclusions(
      exclusions.map((text) => ({ id: randomUuid(), text })),
      chosen,
    ),
    lines: [],
    milestones: [],
    installments: [],
    monthly: null,
    assumptions: '',
  };
}
