import Link from 'next/link';
import type { ReactNode } from 'react';
import { PrintButton } from './PrintButton';

/** What stands around a document on the screen. Nothing of it is printed. */
export function PrintStage({
  back,
  missing,
  canFillProfile,
  controls,
  notices,
  children,
}: {
  back: { href: string; label: string };
  /** From `letterheadOf`. */
  missing: string[];
  /** Only a superadmin sees the business profile in Settings. */
  canFillProfile: boolean;
  controls?: ReactNode;
  notices?: ReactNode;
  /** The document. */
  children: ReactNode;
}) {
  return (
    <div className="pd-stage">
      <Link href={back.href} className="cc-text-link">
        {back.label}
      </Link>
      <div className="pd-tools">
        <PrintButton />
        {controls}
      </div>
      {notices}
      {missing.length > 0 ? (
        <p className="cc-alert">
          Missing from the business profile, so not printed: {missing.join(', ')}.{' '}
          {canFillProfile ? (
            <Link href="/settings#business-profile" className="cc-text-link">
              Complete it in Settings
            </Link>
          ) : (
            'A superadmin can complete it in Settings.'
          )}
        </p>
      ) : null}
      {children}
    </div>
  );
}
