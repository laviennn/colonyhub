'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { UserRecord } from '@colonyhub/db';
import { groupMenus, mobileTabs, visibleMenus } from '@colonyhub/db/menus';
import { useBusinessSuite } from './BusinessSuiteProvider';
import { MENU_ICONS } from './menu-icons';
import { MobileMoreSheet } from './MobileMoreSheet';
import { ThemeToggle } from './ThemeToggle';

type AppShellProps = {
  user: UserRecord;
  reviewArticleCount?: number;
  children: React.ReactNode;
};

const MORE_SHEET_ID = 'cc-more-sheet';

/** Every page brings its own shell, so the sidebar would jump to the top on each navigation. */
let sidebarScrollTop = 0;
const SIDEBAR_SCROLL_MARGIN = 24;

export function AppShell({
  user,
  reviewArticleCount = 0,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  const suiteEnabled = useBusinessSuite();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarNavRef = useRef<HTMLElement>(null);

  // Dynamically rendered from ADMIN_MENUS filtered by the user's menu-based RBAC permissions.
  // With a temporary password every page leads back to /account, so no menu is offered.
  const menus = (user.mustChangePassword ? [] : visibleMenus(user, suiteEnabled)).map((menu) => ({
    ...menu,
    badge: menu.key === 'insights' && reviewArticleCount > 0 ? reviewArticleCount : undefined,
    icon: MENU_ICONS[menu.key],
  }));
  const { tabs, more } = mobileTabs(menus);

  const isActive = (href: string) => {
    if (href === '/') return pathname === '/';
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      router.push('/login');
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  };

  const onAccountPage = isActive('/account');
  const activeNav = menus.find((item) => isActive(item.href)) ?? menus[0];

  const moreIsActive = more.some((item) => isActive(item.href));
  const closeMore = useCallback(() => setMoreOpen(false), []);

  useLayoutEffect(() => {
    const nav = sidebarNavRef.current;
    if (!nav) return;
    nav.scrollTop = sidebarScrollTop;
    const current = nav.querySelector('[aria-current="page"]')?.getBoundingClientRect();
    if (!current) return;
    const frame = nav.getBoundingClientRect();
    if (current.top < frame.top) nav.scrollTop -= frame.top - current.top + SIDEBAR_SCROLL_MARGIN;
    if (current.bottom > frame.bottom) nav.scrollTop += current.bottom - frame.bottom + SIDEBAR_SCROLL_MARGIN;
  }, [pathname]);

  const renderNavLink = (item: (typeof menus)[number]) => (
    <Link
      key={item.key}
      href={item.href}
      className="cc-nav-link"
      aria-current={isActive(item.href) ? 'page' : undefined}
    >
      {item.icon}
      <span>{item.label}</span>
      {item.badge ? <span className="cc-nav-badge">{item.badge}</span> : null}
    </Link>
  );

  return (
    <div className="cc-shell">
      {/* Desktop Sidebar */}
      <aside
        className={suiteEnabled ? 'cc-sidebar cc-sidebar--grouped' : 'cc-sidebar'}
        aria-label="Command Center navigation"
      >
        <div>
          <Link href="/" className="cc-brand">
            <svg width="26" height="26" viewBox="0 0 36 36" aria-hidden="true">
              <circle
                cx="18"
                cy="18"
                r="14"
                fill="none"
                stroke="#8A94F2"
                strokeWidth="3.5"
                strokeDasharray="68 20"
                strokeLinecap="round"
              />
              <circle cx="18" cy="18" r="4" fill="#C6F432" />
            </svg>
            <div>
              <span className="cc-brand-name">colonyhub</span>
              <span className="cc-brand-sub">Command Center</span>
            </div>
          </Link>

          {suiteEnabled ? (
            <nav
              className="cc-nav"
              ref={sidebarNavRef}
              onScroll={(event) => {
                sidebarScrollTop = event.currentTarget.scrollTop;
              }}
            >
              {groupMenus(menus).map(({ group, label, items }) =>
                label ? (
                  <div key={group} role="group" aria-labelledby={`cc-nav-${group}`} className="cc-nav-group">
                    <span id={`cc-nav-${group}`} className="cc-nav-group-title">
                      {label}
                    </span>
                    {items.map(renderNavLink)}
                  </div>
                ) : (
                  items.map(renderNavLink)
                ),
              )}
            </nav>
          ) : (
            <nav className="cc-nav">{menus.map(renderNavLink)}</nav>
          )}
        </div>

        <div className="cc-sidebar-foot">
          <Link
            href="/account"
            className="cc-user-card cc-user-card--link"
            aria-label={`Account: ${user.displayName}, ${user.roleName}`}
            aria-current={onAccountPage ? 'page' : undefined}
          >
            <div className="cc-user-name">{user.displayName}</div>
            <div className="cc-user-role">{user.roleName}</div>
          </Link>
          <div className="cc-sidebar-actions">
            <ThemeToggle compact />
            <button
              type="button"
              className="cc-signout-btn"
              data-leaves-page
              onClick={handleLogout}
              disabled={signingOut}
            >
              {signingOut ? 'Signing out...' : 'Sign out'}
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Native Top App Bar */}
      <header className="cc-mobile-topbar" inert={moreOpen}>
        <div className="cc-mobile-topbar-title">
          <svg width="22" height="22" viewBox="0 0 36 36" aria-hidden="true">
            <circle
              cx="18"
              cy="18"
              r="14"
              fill="none"
              stroke="#8A94F2"
              strokeWidth="3.5"
              strokeDasharray="68 20"
              strokeLinecap="round"
            />
            <circle cx="18" cy="18" r="4" fill="#C6F432" />
          </svg>
          <span>{onAccountPage ? 'Account' : (activeNav?.label ?? 'Overview')}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="cc-badge cc-badge--published">{user.roleSlug}</span>
          <Link
            href="/account"
            className="cc-mobile-account-btn"
            aria-label="Account"
            aria-current={onAccountPage ? 'page' : undefined}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
              <circle cx="12" cy="8.5" r="3.5" />
              <path d="M5 19.5c1-3.4 3.6-5 7-5s6 1.6 7 5" strokeLinecap="round" />
            </svg>
          </Link>
          <ThemeToggle compact />
          <button
            type="button"
            className="cc-mobile-exit-btn"
            data-leaves-page
            onClick={handleLogout}
            disabled={signingOut}
          >
            Exit
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="cc-main" inert={moreOpen}>
        <div className="cc-container">{children}</div>
      </main>

      {/* Mobile Native Bottom Tab Bar */}
      {menus.length > 0 ? (
        <nav
          className="cc-mobile-tabbar"
          aria-label="Mobile navigation"
          inert={moreOpen}
          style={{
            gridTemplateColumns: `repeat(${tabs.length + (more.length > 0 ? 1 : 0)}, minmax(0, 1fr))`,
          }}
        >
          {tabs.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              className="cc-tab-item"
              aria-current={isActive(item.href) ? 'page' : undefined}
            >
              {item.icon}
              <span>{item.shortLabel}</span>
            </Link>
          ))}
          {more.length > 0 ? (
            <button
              ref={moreButtonRef}
              type="button"
              className="cc-tab-item"
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
              aria-controls={MORE_SHEET_ID}
              aria-current={moreIsActive ? 'true' : undefined}
              onClick={() => setMoreOpen(true)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
              </svg>
              <span>Lainnya</span>
            </button>
          ) : null}
        </nav>
      ) : null}
      {more.length > 0 ? (
        <MobileMoreSheet
          id={MORE_SHEET_ID}
          open={moreOpen}
          onClose={closeMore}
          returnFocusRef={moreButtonRef}
          items={more}
          isActive={isActive}
        />
      ) : null}
    </div>
  );
}
