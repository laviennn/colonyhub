import type { Locale } from '../locales';
import { SERVICE_DETAILS } from '../service-details';
import { UNIT_SLUGS, type UnitSlug } from './common';
import { UNIT_NAMES, withoutHandledExclusions } from './proposals';

/*
 * Needs the texts of all service pages (11 kB compressed), so it has a file of its own. Only a screen
 * that calls it downloads them, thanks to `sideEffects: false` in package.json.
 */

export type PublishedScope = { headings: { title: string; unit: UnitSlug; rows: string[] }[]; exclusions: string[] };

/** What the site publishes as the work of these units, to start a scope with. It never suggests a price. */
export function publishedScope(units: readonly UnitSlug[], locale: Locale): PublishedScope {
  const chosen = UNIT_SLUGS.filter((unit) => units.includes(unit));
  const services = chosen.map((unit) => {
    const service = SERVICE_DETAILS.find(({ slug }) => slug === unit);
    if (!service) throw new Error(`The site has no service page for ${unit}.`);
    return { unit, rows: service.deliverables[locale], exclusions: service.exclusions[locale] };
  });
  const exclusions = [...new Set(services.flatMap((service) => service.exclusions))].map((text) => ({ text }));
  return {
    headings: services.map(({ unit, rows }) => ({ title: UNIT_NAMES[unit], unit, rows: [...rows] })),
    exclusions: withoutHandledExclusions(exclusions, chosen).map(({ text }) => text),
  };
}
