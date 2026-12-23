import type { RouteHandler } from '@/lib/business-route';

const ORIGIN = 'http://cc.test';

export type Call = { params?: Record<string, string>; body?: Record<string, unknown>; query?: string; search?: string };
export type Reply = { status: number; body: any; text: string }; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Asks a route like a browser on our own site would. Without a body it reads. */
export async function callRoute(handler: RouteHandler, { params = {}, body, query = '', search }: Call = {}): Promise<Reply> {
  const response = await handler(
    new Request(`${ORIGIN}/api/business/contoh${query}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        origin: ORIGIN,
        'content-type': 'application/json',
        ...(search === undefined ? {} : { 'x-search': encodeURIComponent(search) }),
      },
      body: body === undefined ? undefined : JSON.stringify({ operationId: crypto.randomUUID(), ...body }),
    }),
    { params: Promise.resolve(params) },
  );
  const text = await response.text();
  return { status: response.status, body: JSON.parse(text), text };
}
