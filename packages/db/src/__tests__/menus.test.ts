import { describe, expect, it } from 'vitest';
import {
  ADMIN_MENUS,
  fullMenuPermission,
  hasMenuPermission,
  mobileTabs,
  normalizePermissionsForMenus,
  visibleMenus,
  type MenuKey,
  type PermissionSubject,
} from '../menus';

const superadmin: PermissionSubject = { isSuperAdmin: true, permissions: {} };

/** A custom role as it is stored: every key of the registry, false unless granted. */
function roleWithView(...keys: MenuKey[]): PermissionSubject {
  const grants = Object.fromEntries(keys.map((key) => [key, { view: true }]));
  return { isSuperAdmin: false, permissions: normalizePermissionsForMenus(grants, { isSuperAdmin: false }) };
}

const keysOf = (menus: readonly { key: string }[]) => menus.map((menu) => menu.key);

const ALL_IN_PLAN_ORDER = [
  'overview',
  'clients',
  'proposals',
  'projects',
  'finance',
  'reports',
  'team',
  'content-calendar',
  'kol',
  'insights',
  'portfolio',
  'tracking',
  'site-settings',
  'settings',
  'changelog',
];
const BEFORE_THE_SUITE = ['overview', 'insights', 'tracking', 'site-settings', 'changelog', 'settings'];

describe('visibleMenus', () => {
  it('gives a superadmin all fifteen menus in the order of the plan while the suite is on', () => {
    expect(keysOf(visibleMenus(superadmin, true))).toEqual(ALL_IN_PLAN_ORDER);
  });

  it('gives a superadmin the six menus of today, in the order of today, while it is off', () => {
    expect(keysOf(visibleMenus(superadmin, false))).toEqual(BEFORE_THE_SUITE);
  });

  it('gives a custom role no business menu until someone grants it', () => {
    const editor = roleWithView('overview', 'insights');
    expect(keysOf(visibleMenus(editor, true))).toEqual(['overview', 'insights']);
    expect(keysOf(visibleMenus(roleWithView('overview', 'insights', 'kol'), true))).toEqual([
      'overview',
      'kol',
      'insights',
    ]);
  });

  it('treats a role that was stored before the business menus existed as not granted', () => {
    const stored: PermissionSubject = {
      isSuperAdmin: false,
      permissions: { overview: { view: true, create: false, edit: false, publish: false, delete: false } },
    };
    expect(keysOf(visibleMenus(stored, true))).toEqual(['overview']);
  });

  it('hides granted business menus while the suite is off', () => {
    expect(keysOf(visibleMenus(roleWithView('overview', 'finance', 'clients'), false))).toEqual(['overview']);
  });
});

describe('mobileTabs', () => {
  it('keeps up to six menus together, as today', () => {
    const menus = visibleMenus(superadmin, false);
    expect(mobileTabs(menus)).toEqual({ tabs: menus, more: [] });
    const six = visibleMenus(roleWithView('overview', 'clients', 'projects', 'kol', 'insights', 'settings'), true);
    expect(mobileTabs(six)).toEqual({ tabs: six, more: [] });
    expect(mobileTabs([])).toEqual({ tabs: [], more: [] });
  });

  it('shows four tabs and moves the other eleven to the sheet', () => {
    const { tabs, more } = mobileTabs(visibleMenus(superadmin, true));
    expect(keysOf(tabs)).toEqual(['overview', 'clients', 'projects', 'finance']);
    expect(keysOf(more)).toEqual([
      'proposals',
      'reports',
      'team',
      'content-calendar',
      'kol',
      'insights',
      'portfolio',
      'tracking',
      'site-settings',
      'settings',
      'changelog',
    ]);
  });

  it('fills the place of a missing primary menu with the next one in registry order', () => {
    const everything = Object.fromEntries(ADMIN_MENUS.map((menu) => [menu.key, fullMenuPermission(menu)]));
    const withoutFinance: PermissionSubject = {
      isSuperAdmin: false,
      permissions: { ...everything, finance: { ...everything.finance!, view: false } },
    };
    const { tabs, more } = mobileTabs(visibleMenus(withoutFinance, true));
    expect(keysOf(tabs)).toEqual(['overview', 'clients', 'projects', 'proposals']);
    expect(more).toHaveLength(10);
    expect(keysOf(more)).not.toContain('finance');
    expect(keysOf(more)).not.toContain('proposals');
  });

  it('still fills four tabs when no primary menu is granted', () => {
    const menus = visibleMenus(
      roleWithView('team', 'kol', 'insights', 'portfolio', 'tracking', 'settings', 'changelog'),
      true,
    );
    const { tabs, more } = mobileTabs(menus);
    expect(keysOf(tabs)).toEqual(['team', 'kol', 'insights', 'portfolio']);
    expect(keysOf(more)).toEqual(['tracking', 'settings', 'changelog']);
  });
});

describe('the registry', () => {
  it('has the business menus with the addresses and actions of the plan', () => {
    const business = ADMIN_MENUS.filter((menu) => menu.suite === 'business');
    expect(business.map((menu) => [menu.key, menu.group, menu.href, menu.actions.join(' ')])).toEqual([
      ['clients', 'bisnis', '/clients', 'view create edit delete'],
      ['proposals', 'bisnis', '/proposals', 'view create edit publish delete'],
      ['projects', 'bisnis', '/projects', 'view create edit publish delete'],
      ['finance', 'bisnis', '/finance', 'view create edit publish delete'],
      ['reports', 'bisnis', '/reports', 'view create edit publish delete'],
      ['team', 'bisnis', '/team', 'view create edit delete'],
      ['content-calendar', 'sosial', '/content-calendar', 'view create edit publish delete'],
      ['kol', 'sosial', '/kol', 'view create edit delete'],
      ['portfolio', 'website', '/portfolio', 'view create edit publish delete'],
    ]);
  });

  it('has unique keys and addresses', () => {
    expect(new Set(ADMIN_MENUS.map((menu) => menu.key)).size).toBe(ADMIN_MENUS.length);
    expect(new Set(ADMIN_MENUS.map((menu) => menu.href)).size).toBe(ADMIN_MENUS.length);
  });

  it('refuses a misspelled menu at typecheck', () => {
    // @ts-expect-error 'finances' is not a menu. A superadmin passes every check, so only the type can catch it.
    expect(hasMenuPermission(superadmin, 'finances', 'view')).toBe(true);
    // @ts-expect-error The same for the names of the registry.
    const key: MenuKey = 'client';
    expect(keysOf(ADMIN_MENUS)).not.toContain(key);
  });
});
