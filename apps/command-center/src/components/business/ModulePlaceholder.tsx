import type { ReactNode } from 'react';
import { ADMIN_MENUS, type MenuKey } from '@colonyhub/db/menus';

/**
 * Stands in for a module that a later phase builds, so its menu and permissions can already be set up.
 * `children` takes the place of the sentence that says so.
 */
export function ModulePlaceholder({ menu, phase, children }: { menu: MenuKey; phase: number; children?: ReactNode }) {
  const { label, description } = ADMIN_MENUS.find((candidate) => candidate.key === menu)!;
  return (
    <>
      <div className="cc-page-head">
        <div>
          <h1>{label}</h1>
          <p className="cc-page-sub">{description}</p>
        </div>
      </div>
      {children ?? (
        <div className="cc-card">
          <p style={{ color: 'var(--cc-text-muted)' }}>Bagian ini dibangun di fase {phase}.</p>
        </div>
      )}
    </>
  );
}
