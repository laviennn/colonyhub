import type { ClientLocale } from '@colonyhub/content/business';

const PAGE_OF: Record<ClientLocale, [string, string]> = { id: ['Halaman ', ' dari '], en: ['Page ', ' of '] };

/** As a CSS string that can neither end early nor close the style element around it. */
const cssText = (text: string) =>
  `"${text.replace(/["\\<\n\r\f]/g, (character) => `\\${character.charCodeAt(0).toString(16)} `)}"`;

/**
 * The paper, and what stands at the bottom of every page. Browsers that do not know these margin boxes
 * leave them out. It cannot be in print.css: the texts differ, and a rule for `@page` has no selector, so
 * there it would stay for the pages of the app that are opened afterwards.
 */
export function pageRules(name: string, locale: ClientLocale): string {
  const [page, of] = PAGE_OF[locale];
  const font = 'font:400 8pt var(--f-body);color:var(--slate);vertical-align:top;padding-top:5mm';
  return (
    '@page{size:A4;margin:16mm 18mm 20mm;' +
    `@bottom-left{content:${cssText(`colonyhub · ${name}`)};${font}}` +
    `@bottom-right{content:${cssText(page)} counter(page) ${cssText(of)} counter(pages);${font}}}`
  );
}
