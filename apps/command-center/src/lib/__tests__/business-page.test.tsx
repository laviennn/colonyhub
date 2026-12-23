import { resetBusinessTestDatabase } from '@colonyhub/db/business/testing';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { businessPage, type BusinessPageContext } from '@/lib/business-page';
import { signInWith, openLocalStore } from './accounts-fixture';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const session = vi.hoisted(() => ({ token: undefined as string | undefined }));
const connection = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (session.token ? { value: session.token } : undefined) }),
}));
vi.mock('next/server', async (original) => ({ ...(await original<object>()), connection }));
vi.mock('next/navigation', () => ({
  // Both end the render by throwing, as in Next.js.
  notFound: () => {
    throw new Error('notFound');
  },
  redirect: (path: string) => {
    throw new Error(`redirect ${path}`);
  },
  usePathname: () => '/contoh',
  useRouter: () => ({}),
}));

type Props = { params: Promise<{ id: string }> };
const render = vi.fn<(props: Props, context: BusinessPageContext) => Promise<React.ReactNode>>(
  async ({ params }) => <p>Isi {(await params).id}</p>,
);
const Page = businessPage<Props>({ menu: 'insights', action: 'view' }, render);
const props = { params: Promise.resolve({ id: '7' }) };
const open = async () => renderToStaticMarkup(await Page(props));

let cleanUp: () => void;
beforeAll(() => {
  cleanUp = openLocalStore();
});
beforeEach(() => {
  process.env.BUSINESS_SUITE_ENABLED = '1';
  delete process.env.DATABASE_URL;
  session.token = undefined;
  render.mockClear();
  connection.mockClear();
});
afterAll(() => {
  delete process.env.BUSINESS_SUITE_ENABLED;
  delete process.env.DATABASE_URL;
  cleanUp();
});

it('does not exist while the suite is switched off, and is never prerendered in that state', async () => {
  delete process.env.BUSINESS_SUITE_ENABLED;
  session.token = (await signInWith('superadmin')).token;
  await expect(open()).rejects.toThrow('notFound');
  expect(connection).toHaveBeenCalled();
});

it('sends visitors to sign in, and a temporary password to the account page', async () => {
  await expect(open()).rejects.toThrow('redirect /login');
  session.token = (await signInWith({ insights: { view: true } }, { mustChangePassword: true })).token;
  await expect(open()).rejects.toThrow('redirect /account');
  expect(render).not.toHaveBeenCalled();
});

it('shows a refusal instead of the page when the role lacks the permission', async () => {
  session.token = (await signInWith({ insights: { edit: true }, tracking: { view: true } })).token;
  const html = await open();
  expect(html).toContain('Access denied');
  expect(html).toContain('insights:view');
  expect(html).not.toContain('Database needed');
  expect(render).not.toHaveBeenCalled();
});

it('says that a database is needed', async () => {
  session.token = (await signInWith({ insights: { view: true } })).token;
  expect(await open()).toContain('Database needed');
  expect(render).not.toHaveBeenCalled();
});

it.skipIf(!databaseUrl)('renders the page with its props, the user and a permission check', async () => {
  await resetBusinessTestDatabase(databaseUrl);
  process.env.DATABASE_URL = databaseUrl;
  const { token, user } = await signInWith({ insights: { view: true } });
  session.token = token;
  expect(await open()).toBe('<p>Isi 7</p>');
  const context = render.mock.calls[0]![1];
  expect(context.user.id).toBe(user.id);
  expect(context.can('insights', 'view')).toBe(true);
  expect(context.can('insights', 'edit')).toBe(false);
});
