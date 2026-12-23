import { isSameOriginRequest } from '@colonyhub/db';

export { readBodyBytes, readJsonBody } from '@colonyhub/db';

/**
 * The session cookie is SameSite=Lax; mutations additionally require a same-origin request so a
 * cross-site page cannot drive a logged-in editor's browser.
 */
export function isSameOriginMutation(request: Request): boolean {
  return isSameOriginRequest(request, process.env.COMMAND_CENTER_URL);
}
