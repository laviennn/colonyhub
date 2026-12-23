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
  // The weight of the labels in the document: one that is used only here would not be loaded.
  const font = 'font:500 7.5pt var(--f-mono);color:var(--slate);vertical-align:top;padding-top:6mm';
  return (
    // No margin at the sides, so that the navy reaches the edge. The content brings its own, see print.css.
    '@page{size:A4;margin:16mm 0 20mm;' +
    `@bottom-left{content:${cssText(`colonyhub · ${name}`)};${font};padding-left:18mm}` +
    `@bottom-right{content:${cssText(page)} counter(page) ${cssText(of)} counter(pages);${font};padding-right:18mm}}` +
    '@page :first{margin-top:0}' +
    '@page cover{margin:0;@bottom-left{content:none}@bottom-right{content:none}}'
  );
}
