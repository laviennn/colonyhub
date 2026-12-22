import { ADMIN_MENUS, type MenuKey } from '@colonyhub/db/menus';

/** Stands in for a module that a later phase builds, so its menu and permissions can already be set up. */
export function ModulePlaceholder({ menu, phase }: { menu: MenuKey; phase: number }) {
  const { label, description } = ADMIN_MENUS.find((candidate) => candidate.key === menu)!;
  return (
    <>
      <div className="cc-page-head">
        <div>
          <h1>{label}</h1>
          <p className="cc-page-sub">{description}</p>
        </div>
      </div>
      <div className="cc-card">
        <p style={{ color: 'var(--cc-text-muted)' }}>Bagian ini dibangun di fase {phase}.</p>
      </div>
    </>
  );
}
