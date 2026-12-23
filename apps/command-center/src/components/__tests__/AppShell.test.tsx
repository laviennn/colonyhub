import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ADMIN_MENUS,
  normalizePermissionsForMenus,
  type MenuKey,
  type UserRecord,
} from '@colonyhub/db';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/components/AppShell';
import { BusinessSuiteProvider } from '@/components/BusinessSuiteProvider';

const address = vi.hoisted(() => ({ path: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => address.path, useRouter: () => ({}) }));

function person(access: 'superadmin' | MenuKey[], more: Partial<UserRecord> = {}): UserRecord {
  const isSuperAdmin = access === 'superadmin';
  const grants = isSuperAdmin ? {} : Object.fromEntries(access.map((key) => [key, { view: true }]));
  return {
    id: '1',
    email: 'akun@contoh.test',
    displayName: 'Akun Contoh',
    role: 'admin',
    roleId: '1',
    roleSlug: isSuperAdmin ? 'superadmin' : 'contoh',
    roleName: 'Peran Contoh',
    isSuperAdmin,
    permissions: normalizePermissionsForMenus(grants, { isSuperAdmin }),
    mfaEnabled: false,
    status: 'active',
    mustChangePassword: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...more,
  };
}

function shell(user: UserRecord, suite: boolean) {
  const html = renderToStaticMarkup(
    <BusinessSuiteProvider enabled={suite}>
      <AppShell user={user}>isi</AppShell>
    </BusinessSuiteProvider>,
  );
  const [desktop = '', phone = ''] = html.split('<main');
  const [tabbar = '', sheet = ''] = phone.split('class="cc-sheet"');
  const labels = (part: string) =>
    [...part.matchAll(/<\/svg><span>([^<]*)<\/span><\/(?:a|button)>/g)].map((match) => match[1]!.replace('&amp;', '&'));
  return { html, desktop: desktop.split('<header')[0]!, tabbar, sheet, labels };
}

beforeEach(() => {
  address.path = '/';
});

describe('with the suite switched off', () => {
  it('shows the menus of today, without groups or a sheet', () => {
    const { html, desktop, tabbar, labels } = shell(person('superadmin'), false);
    const sidebar = ['Overview', 'Insights', 'Tracking', 'Site Settings', 'Changelog', 'Settings'];
    expect(labels(desktop).filter((label) => label !== 'Dark mode')).toEqual(sidebar);
    expect(labels(tabbar)).toEqual(['Overview', 'Insights', 'Tracking', 'Site', 'Log', 'Settings']);
    expect(html).not.toMatch(/Other|cc-sheet|cc-nav-group|grouped|Business/);
  });
});

describe('with the suite switched on', () => {
  it('groups the sidebar under headings', () => {
    const { desktop } = shell(person('superadmin'), true);
    const lines = [...desktop.matchAll(/cc-nav-group-title"[^>]*>([^<]*)<|<span>([^<]*)<\/span><\/a>/g)].map((match) =>
      match[1] ? `# ${match[1]}` : match[2]!.replace('&amp;', '&'),
    );
    expect(lines).toEqual([
      'Overview',
      '# Business',
      'Leads & Clients',
      'Proposals',
      'Projects',
      'Finance',
      'Reports',
      'Team',
      '# Social',
      'Content Calendar',
      'KOL',
      '# Website',
      'Insights',
      'Portfolio',
      'Tracking',
      'Site Settings',
      '# System',
      'Settings',
      'Changelog',
    ]);
  });

  it('offers four tabs and a closed sheet with the rest', () => {
    const { tabbar, sheet, labels } = shell(person('superadmin'), true);
    expect(labels(tabbar)).toEqual(['Overview', 'Clients', 'Projects', 'Finance', 'More']);
    expect(labels(sheet)).toHaveLength(11);
    expect(sheet).toMatch(/^[^>]*inert/);
    expect(tabbar).toMatch(/<button[^>]*aria-expanded="false"/);
  });

  it('marks More while the open page is in the sheet', () => {
    const moreButton = (path: string) => {
      address.path = path;
      return shell(person('superadmin'), true).tabbar.match(/<button[^>]*>/)![0];
    };
    expect(moreButton('/kol/7')).toContain('aria-current="true"');
    expect(moreButton('/finance')).not.toContain('aria-current');
  });

  it('gives a role without business grants no business menu and no sheet', () => {
    const { html, tabbar, labels } = shell(person(['overview', 'insights']), true);
    expect(labels(tabbar)).toEqual(['Overview', 'Insights']);
    expect(html).not.toMatch(/Other|cc-sheet|Business|Finance/);
  });

  it('offers no menu while the password is temporary', () => {
    const { html } = shell(person('superadmin', { mustChangePassword: true }), true);
    expect(html).not.toMatch(/cc-nav-link|cc-tab-item|cc-sheet/);
  });
});

it('every menu has a page', () => {
  const app = fileURLToPath(new URL('../../app', import.meta.url));
  expect(ADMIN_MENUS.filter((menu) => !fs.existsSync(`${app}${menu.href}/page.tsx`)).map((menu) => menu.key)).toEqual([]);
});
