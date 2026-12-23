'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { shiftPeriod, type Period } from '@colonyhub/content/business';
import { ChevronIcon } from '@/components/icons';
import { formatPeriod } from '../shared';
import { financeHref, type FinanceParams } from './params';

const MONTHS_BACK = 36;

/** The month of everything on the page. It stands in the address, and none after this month can be chosen. */
export function PeriodPicker({ params, thisMonth }: { params: FinanceParams; thisMonth: Period }) {
  const router = useRouter();
  const { bulan } = params;
  const hrefOf = (month: Period) => financeHref({ ...params, bulan: month });
  const months = Array.from({ length: MONTHS_BACK }, (_, index) => shiftPeriod(thisMonth, -index));
  if (!months.includes(bulan)) months.push(bulan);
  const isLatest = bulan >= thisMonth;
  const previous = shiftPeriod(bulan, -1);
  const next = shiftPeriod(bulan, 1);
  return (
    <div role="group" aria-label="Bulan" className="cc-fin-period">
      <Link href={hrefOf(previous)} scroll={false} className="cc-btn cc-btn--ghost" aria-label={`Bulan sebelumnya, ${formatPeriod(previous)}`}>
        <ChevronIcon direction="left" />
      </Link>
      <select
        className="cc-select"
        aria-label="Pilih bulan"
        value={bulan}
        onChange={(event) => router.push(hrefOf(event.target.value), { scroll: false })}
      >
        {months.map((month) => (
          <option key={month} value={month}>
            {formatPeriod(month)}
          </option>
        ))}
      </select>
      {isLatest ? (
        <button type="button" className="cc-btn cc-btn--ghost" disabled aria-label="Bulan berikutnya belum berjalan">
          <ChevronIcon direction="right" />
        </button>
      ) : (
        <Link href={hrefOf(next)} scroll={false} className="cc-btn cc-btn--ghost" aria-label={`Bulan berikutnya, ${formatPeriod(next)}`}>
          <ChevronIcon direction="right" />
        </Link>
      )}
    </div>
  );
}
