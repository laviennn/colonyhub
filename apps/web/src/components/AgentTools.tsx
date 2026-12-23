'use client';

import { useEffect } from 'react';

type AgentTool = {
  name: string;
  title: string;
  description: string;
  inputSchema: object;
  annotations: { readOnlyHint: boolean };
  execute: () => Promise<{ content: { type: 'text'; text: string }[] }>;
};
type ModelContext = { registerTool?: (tool: AgentTool, options: { signal: AbortSignal }) => unknown };

const NO_INPUT = { type: 'object', properties: {} };
const answer = (text: string) => ({ content: [{ type: 'text' as const, text }] });

/**
 * WebMCP (a W3C community draft): lets an assistant in the visitor's browser ask for what the site already
 * says in public. Both tools only read; contacting colonyhub stays with the visitor.
 */
export function AgentTools({ contact }: { contact: { email: string; whatsapp: string; page: string } }) {
  const { email, whatsapp, page } = contact;

  useEffect(() => {
    const context =
      (document as Document & { modelContext?: ModelContext }).modelContext ??
      (navigator as Navigator & { modelContext?: ModelContext }).modelContext;
    if (!context?.registerTool) return;

    const tools: AgentTool[] = [
      {
        name: 'get_colonyhub_overview',
        title: 'colonyhub overview',
        description:
          'Returns what colonyhub offers: its six service units, main pages and published articles, each with its address, as Markdown.',
        inputSchema: NO_INPUT,
        annotations: { readOnlyHint: true },
        execute: async () => {
          const response = await fetch('/llms.txt');
          if (!response.ok) throw new Error('The overview could not be loaded.');
          return answer(await response.text());
        },
      },
      {
        name: 'get_contact_options',
        title: 'Contact options',
        description:
          'Returns how a visitor can reach colonyhub for a free consultation: WhatsApp number, email address and contact page. Sends nothing.',
        inputSchema: NO_INPUT,
        annotations: { readOnlyHint: true },
        execute: async () => answer(JSON.stringify({ whatsapp, email, contactPage: page })),
      },
    ];

    const controller = new AbortController();
    for (const tool of tools) {
      // A browser that knows another version of the draft may refuse; the page does not need the tools.
      Promise.resolve()
        .then(() => context.registerTool?.(tool, { signal: controller.signal }))
        .catch(() => {});
    }
    return () => controller.abort();
  }, [email, whatsapp, page]);

  return null;
}
