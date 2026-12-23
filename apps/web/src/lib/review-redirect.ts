/**
 * A client may put a language in front of a link, as on the rest of the site. The site's own 404 would load
 * its trackers with the address, so this leads to the page, which has the language of the proposal.
 */
export function withoutLanguage(request: Request): Response {
  const { pathname, search } = new URL(request.url);
  return new Response(null, { status: 308, headers: { Location: pathname.replace(/^\/(en|id)/, '') + search } });
}
