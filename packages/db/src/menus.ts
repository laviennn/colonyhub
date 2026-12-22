export type MenuAction = 'view' | 'create' | 'edit' | 'publish' | 'delete';

export type MenuPermissionFlags = {
  view: boolean;
  create: boolean;
  edit: boolean;
  publish: boolean;
  delete: boolean;
};

export type MenuGroup = 'utama' | 'bisnis' | 'sosial' | 'website' | 'sistem';

export type AdminMenuDefinition = {
  key: string;
  label: string;
  shortLabel: string;
  href: string;
  description: string;
  actions: readonly MenuAction[];
  group: MenuGroup;
  /** Business menus only show up while the business suite is switched on. */
  suite: 'core' | 'business';
  /** Keeps its own tab on phones when there are too many menus for the tab bar. */
  mobilePrimary: boolean;
};

/** `utama` has no heading: it stands above the groups. */
export const MENU_GROUP_LABELS: Record<MenuGroup, string | null> = {
  utama: null,
  bisnis: 'Bisnis',
  sosial: 'Sosial',
  website: 'Website',
  sistem: 'Sistem',
};

/**
 * Single Menu Registry (technical-guidelines.md §2.1).
 * Adding a new menu here automatically registers its RBAC permissions:
 * - `superadmin` automatically receives full access (`*`).
 * - All custom roles default to deny (fail-closed) until `superadmin` enables permissions.
 *
 * The order is the order of the navigation, so menus of one group stay together.
 */
export const ADMIN_MENUS = [
  {
    key: 'overview',
    label: 'Overview',
    shortLabel: 'Overview',
    href: '/',
    description: 'Workspace summary, review queue, and recent activity.',
    actions: ['view'],
    group: 'utama',
    suite: 'core',
    mobilePrimary: true,
  },
  {
    key: 'clients',
    label: 'Prospek & Klien',
    shortLabel: 'Klien',
    href: '/clients',
    description: 'Prospek, tindak lanjut, data klien, dan perpanjangan.',
    actions: ['view', 'create', 'edit', 'delete'],
    group: 'bisnis',
    suite: 'business',
    mobilePrimary: true,
  },
  {
    key: 'proposals',
    label: 'Proposal',
    shortLabel: 'Proposal',
    href: '/proposals',
    description: 'Proposal dan persetujuan klien lewat tautan.',
    actions: ['view', 'create', 'edit', 'publish', 'delete'],
    group: 'bisnis',
    suite: 'business',
    mobilePrimary: false,
  },
  {
    key: 'projects',
    label: 'Proyek',
    shortLabel: 'Proyek',
    href: '/projects',
    description: 'Papan proyek, tahap kerja, dan hasil untuk disetujui klien.',
    actions: ['view', 'create', 'edit', 'publish', 'delete'],
    group: 'bisnis',
    suite: 'business',
    mobilePrimary: true,
  },
  {
    key: 'finance',
    label: 'Finance',
    shortLabel: 'Finance',
    href: '/finance',
    description: 'Invoice, pembayaran, pengeluaran, dan retainer.',
    actions: ['view', 'create', 'edit', 'publish', 'delete'],
    group: 'bisnis',
    suite: 'business',
    mobilePrimary: true,
  },
  {
    key: 'reports',
    label: 'Laporan',
    shortLabel: 'Laporan',
    href: '/reports',
    description: 'Laporan bulanan untuk klien.',
    actions: ['view', 'create', 'edit', 'publish', 'delete'],
    group: 'bisnis',
    suite: 'business',
    mobilePrimary: false,
  },
  {
    key: 'team',
    label: 'Tim',
    shortLabel: 'Tim',
    href: '/team',
    description: 'Anggota tim dan freelancer.',
    actions: ['view', 'create', 'edit', 'delete'],
    group: 'bisnis',
    suite: 'business',
    mobilePrimary: false,
  },
  {
    key: 'content-calendar',
    label: 'Kalender Konten',
    shortLabel: 'Konten',
    href: '/content-calendar',
    description: 'Rencana konten media sosial dan persetujuan klien.',
    actions: ['view', 'create', 'edit', 'publish', 'delete'],
    group: 'sosial',
    suite: 'business',
    mobilePrimary: false,
  },
  {
    key: 'kol',
    label: 'KOL',
    shortLabel: 'KOL',
    href: '/kol',
    description: 'Daftar kreator dan kampanye.',
    actions: ['view', 'create', 'edit', 'delete'],
    group: 'sosial',
    suite: 'business',
    mobilePrimary: false,
  },
  {
    key: 'insights',
    label: 'Insights',
    shortLabel: 'Insights',
    href: '/articles',
    description: 'Bilingual editorial articles, private preview, and publishing.',
    actions: ['view', 'create', 'edit', 'publish', 'delete'],
    group: 'website',
    suite: 'core',
    mobilePrimary: false,
  },
  {
    key: 'portfolio',
    label: 'Portofolio',
    shortLabel: 'Portofolio',
    href: '/portfolio',
    description: 'Karya dan testimoni yang tampil di colonyhub.id.',
    actions: ['view', 'create', 'edit', 'publish', 'delete'],
    group: 'website',
    suite: 'business',
    mobilePrimary: false,
  },
  {
    key: 'tracking',
    label: 'Tracking',
    shortLabel: 'Tracking',
    href: '/tracking',
    description: 'Google Analytics 4, Google Tag Manager, and Meta Pixel IDs synced to the public site.',
    actions: ['view', 'edit'],
    group: 'website',
    suite: 'core',
    mobilePrimary: false,
  },
  {
    key: 'site-settings',
    label: 'Site Settings',
    shortLabel: 'Site',
    href: '/site-settings',
    description: 'SEO titles and descriptions, CTA buttons, WhatsApp, email and social profiles for colonyhub.id.',
    actions: ['view', 'edit', 'publish'],
    group: 'website',
    suite: 'core',
    mobilePrimary: false,
  },
  {
    key: 'settings',
    label: 'Settings',
    shortLabel: 'Settings',
    href: '/settings',
    description: 'Roles & menu permissions, team accounts, authors, and categories.',
    actions: ['view', 'create', 'edit', 'delete'],
    group: 'sistem',
    suite: 'core',
    mobilePrimary: false,
  },
  {
    key: 'changelog',
    label: 'Changelog',
    shortLabel: 'Log',
    href: '/changelog',
    description: 'Release history and verified changes shipped across colonyhub.id and Command Center.',
    actions: ['view'],
    group: 'sistem',
    suite: 'core',
    mobilePrimary: false,
  },
] as const satisfies readonly AdminMenuDefinition[];

export type AdminMenu = (typeof ADMIN_MENUS)[number];
export type MenuKey = AdminMenu['key'];

export type PermissionSubject = {
  isSuperAdmin: boolean;
  permissions: Record<string, MenuPermissionFlags>;
};

/**
 * Authoritative Menu-Based RBAC check (browser & server safe).
 * - `superadmin` always returns true (including for newly registered menus).
 * - Custom roles are fail-closed (false) unless explicitly granted by superadmin.
 */
export function hasMenuPermission(
  subject: PermissionSubject | null | undefined,
  menuKey: MenuKey,
  action: MenuAction,
): boolean {
  if (!subject) return false;
  if (subject.isSuperAdmin) return true;
  return Boolean(subject.permissions[menuKey]?.[action]);
}

/** The navigation as it was before the business suite. It stays this way while the suite is off. */
const ORDER_WITHOUT_SUITE: readonly MenuKey[] = [
  'overview',
  'insights',
  'tracking',
  'site-settings',
  'changelog',
  'settings',
];

/** The menus this user may open, in navigation order. */
export function visibleMenus(subject: PermissionSubject, suiteEnabled: boolean): AdminMenu[] {
  const allowed = ADMIN_MENUS.filter((menu) => hasMenuPermission(subject, menu.key, 'view'));
  if (suiteEnabled) return allowed;
  return allowed
    .filter((menu) => menu.suite === 'core')
    .sort((a, b) => ORDER_WITHOUT_SUITE.indexOf(a.key) - ORDER_WITHOUT_SUITE.indexOf(b.key));
}

/** Splits a list in navigation order into its groups. */
export function groupMenus<M extends AdminMenuDefinition>(
  menus: readonly M[],
): { group: MenuGroup; label: string | null; items: M[] }[] {
  const groups = new Map<MenuGroup, M[]>();
  for (const menu of menus) groups.set(menu.group, [...(groups.get(menu.group) ?? []), menu]);
  return [...groups].map(([group, items]) => ({ group, label: MENU_GROUP_LABELS[group], items }));
}

const MAX_MENUS_WITHOUT_SHEET = 6;
const TABS_NEXT_TO_SHEET = 4;

/**
 * Splits the menus between the tab bar on phones and the sheet behind "Lainnya". Primary menus come
 * first; when the user lacks one, the next menu in registry order takes the free tab.
 */
export function mobileTabs<M extends AdminMenuDefinition>(menus: readonly M[]): { tabs: M[]; more: M[] } {
  if (menus.length <= MAX_MENUS_WITHOUT_SHEET) return { tabs: [...menus], more: [] };
  const byPriority = [...menus.filter((menu) => menu.mobilePrimary), ...menus.filter((menu) => !menu.mobilePrimary)];
  const tabs = byPriority.slice(0, TABS_NEXT_TO_SHEET);
  return { tabs, more: menus.filter((menu) => !tabs.includes(menu)) };
}

export function emptyMenuPermission(): MenuPermissionFlags {
  return {
    view: false,
    create: false,
    edit: false,
    publish: false,
    delete: false,
  };
}

export function fullMenuPermission(menu?: AdminMenuDefinition): MenuPermissionFlags {
  if (!menu) {
    return { view: true, create: true, edit: true, publish: true, delete: true };
  }
  return {
    view: menu.actions.includes('view'),
    create: menu.actions.includes('create'),
    edit: menu.actions.includes('edit'),
    publish: menu.actions.includes('publish'),
    delete: menu.actions.includes('delete'),
  };
}

/**
 * Normalizes a role's permission map against `ADMIN_MENUS`.
 * Any menu newly added to `ADMIN_MENUS` is automatically present:
 * - `true` for `superadmin`
 * - `false` (fail-closed) for every other role until granted by `superadmin`.
 */
export function normalizePermissionsForMenus(
  input: Partial<Record<string, Partial<MenuPermissionFlags>>> | undefined,
  options: { isSuperAdmin: boolean },
  menus: readonly AdminMenuDefinition[] = ADMIN_MENUS,
): Record<string, MenuPermissionFlags> {
  const result: Record<string, MenuPermissionFlags> = {};
  for (const menu of menus) {
    if (options.isSuperAdmin) {
      result[menu.key] = fullMenuPermission(menu);
      continue;
    }
    const raw = input?.[menu.key];
    result[menu.key] = {
      view: menu.actions.includes('view') && Boolean(raw?.view),
      create: menu.actions.includes('create') && Boolean(raw?.create),
      edit: menu.actions.includes('edit') && Boolean(raw?.edit),
      publish: menu.actions.includes('publish') && Boolean(raw?.publish),
      delete: menu.actions.includes('delete') && Boolean(raw?.delete),
    };
  }
  return result;
}
