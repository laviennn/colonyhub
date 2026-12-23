import crypto from 'node:crypto';
import { resetBusinessTestDatabase } from '@colonyhub/db/business/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as anonymize from '@/app/api/business/clients/[id]/anonymize/route';
import * as portfolio from '@/app/api/business/portfolio/route';
import * as work from '@/app/api/business/portfolio/[id]/route';
import * as publishWork from '@/app/api/business/portfolio/[id]/publish/route';
import * as askPermission from '@/app/api/business/portfolio/[id]/request-permission/route';
import * as withdrawWork from '@/app/api/business/portfolio/[id]/withdraw/route';
import * as reports from '@/app/api/business/reports/route';
import * as report from '@/app/api/business/reports/[id]/route';
import * as deleteReport from '@/app/api/business/reports/[id]/delete/route';
import * as shareReport from '@/app/api/business/reports/[id]/share/route';
import * as testimonials from '@/app/api/business/testimonials/route';
import * as testimonial from '@/app/api/business/testimonials/[id]/route';
import * as publishTestimonial from '@/app/api/business/testimonials/[id]/publish/route';
import * as withdrawTestimonial from '@/app/api/business/testimonials/[id]/withdraw/route';
import * as askTestimonial from '@/app/api/business/testimonials/request/route';
import type { RouteHandler } from '@/lib/business-route';
import { signInWith } from './accounts-fixture';
import { callRoute } from './api-call';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const session = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (session.token ? { value: session.token } : undefined) }),
}));

const NOBODY = crypto.randomUUID();
type Action = 'view' | 'create' | 'edit' | 'publish' | 'delete';
/** Every route of this phase, with the one permission it asks for. */
const ROUTES: [name: string, menu: 'reports' | 'portfolio' | 'clients', action: Action, handler: RouteHandler, isRead?: true][] = [
  ['list reports', 'reports', 'view', reports.GET, true],
  ['read a report', 'reports', 'view', report.GET, true],
  ['add a report', 'reports', 'create', reports.POST],
  ['change a report', 'reports', 'edit', report.PATCH],
  ['share a report', 'reports', 'publish', shareReport.POST],
  ['delete a report', 'reports', 'delete', deleteReport.POST],
  ['list work', 'portfolio', 'view', portfolio.GET, true],
  ['read work', 'portfolio', 'view', work.GET, true],
  ['add work', 'portfolio', 'create', portfolio.POST],
  ['change work', 'portfolio', 'edit', work.PATCH],
  ['ask permission for work', 'portfolio', 'publish', askPermission.POST],
  ['publish work', 'portfolio', 'publish', publishWork.POST],
  ['withdraw work', 'portfolio', 'delete', withdrawWork.POST],
  ['list testimonials', 'portfolio', 'view', testimonials.GET, true],
  ['read a testimonial', 'portfolio', 'view', testimonial.GET, true],
  ['ask for a testimonial', 'portfolio', 'publish', askTestimonial.POST],
  ['publish a testimonial', 'portfolio', 'publish', publishTestimonial.PATCH],
  ['withdraw a testimonial', 'portfolio', 'delete', withdrawTestimonial.POST],
  ['see what anonymizing takes away', 'clients', 'delete', anonymize.GET, true],
];
const ACTIONS: Action[] = ['view', 'create', 'edit', 'publish', 'delete'];

describe.skipIf(!databaseUrl)('routes of reports, portfolio and testimonials', () => {
  beforeAll(async () => {
    vi.stubEnv('BUSINESS_SUITE_ENABLED', '1');
    vi.stubEnv('DATABASE_URL', databaseUrl);
    await resetBusinessTestDatabase(databaseUrl);
  });
  afterAll(() => vi.unstubAllEnvs());

  it.each(ROUTES)('%s asks for %s:%s and nothing less', async (_name, menu, action, handler, isRead) => {
    const call = () => callRoute(handler, { params: { id: NOBODY }, body: isRead ? undefined : {} });
    session.token = undefined;
    expect((await call()).status).toBe(401);
    const others = Object.fromEntries(ACTIONS.filter((other) => other !== action).map((other) => [other, true]));
    // Every menu needs `view` to be granted at all, so the matrix is asked with everything but this one.
    session.token = (await signInWith({ [menu]: others })).token;
    expect((await call()).status).toBe(403);
    session.token = (await signInWith({ [menu]: { view: true, [action]: true } })).token;
    expect((await call()).status).not.toBe(403);
  });

  it('has no way to write a quote', async () => {
    session.token = (await signInWith('superadmin')).token;
    const change = { expectedRevision: 1, patch: { translation: null, quote: 'Kutipan karangan' } };
    expect((await callRoute(publishTestimonial.PATCH, { params: { id: NOBODY }, body: change })).status).toBe(400);
    const input = { clientId: NOBODY, clientProjectId: null, units: ['creative'], quote: 'Kutipan karangan' };
    expect((await callRoute(askTestimonial.POST, { body: { input } })).status).toBe(400);
    expect(Object.keys(testimonial)).toEqual(['GET']);
  });
});
