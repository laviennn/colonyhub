'use client';

import { useState } from 'react';
import type { CalendarDay, IsoDate, Period } from '@colonyhub/content/business';
import { formatDate, formatPeriod } from '../shared';
import { CONTENT_STATUS_LABELS } from './labels';
import { placeOf, RESEND } from './parts';
import type { ContentItem } from './types';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const SHOWN_PER_DAY = 3;

type Props = {
  weeks: CalendarDay<ContentItem>[][];
  period: Period;
  today: IsoDate;
  showClient: boolean;
  onOpen: (item: ContentItem) => void;
};

/** A month as a table, a week per row. */
export function ContentMonth({ weeks, period, today, showClient, onOpen }: Props) {
  const [allOf, setAllOf] = useState<IsoDate | null>(null);
  return (
    <div className="cc-month-scroll" role="region" aria-label={`Calendar ${formatPeriod(period)}`} tabIndex={0}>
      <table className="cc-month">
        <caption className="cc-sr">Content {formatPeriod(period)}, one week per row from Monday</caption>
        <thead>
          <tr>
            {DAYS.map((day) => (
              <th key={day} scope="col">
                <span aria-hidden="true">{day.slice(0, 3)}</span>
                <span className="cc-sr">{day}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week[0]!.date}>
              {week.map(({ date, inMonth, items }) => {
                const shown = allOf === date ? items : items.slice(0, SHOWN_PER_DAY);
                const left = items.length - shown.length;
                return (
                  <td key={date} className={inMonth ? undefined : 'is-outside'}>
                    <p className={date === today ? 'cc-month-day is-today' : 'cc-month-day'}>
                      <time dateTime={date} aria-label={formatDate(date)}>
                        {Number(date.slice(8))}
                      </time>
                      {date === today ? <span> today</span> : null}
                    </p>
                    {items.length > 0 ? (
                      <ul>
                        {shown.map((item) => (
                          <li key={item.id}>
                            <button type="button" className="cc-month-item" onClick={() => onOpen(item)}>
                              <span className="cc-month-place">{placeOf(item)}</span>
                              <strong>{item.title}</strong>
                              {showClient ? <span>{item.clientName}</span> : null}
                              <span className={`cc-month-status ${item.needsResend ? 'cc-month-resend' : `cc-month-status--${item.status}`}`}>
                                {item.needsResend ? RESEND : CONTENT_STATUS_LABELS[item.status]}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {items.length > SHOWN_PER_DAY ? (
                      <button
                        type="button"
                        className="cc-month-more"
                        aria-expanded={left === 0}
                        onClick={() => setAllOf(left === 0 ? null : date)}
                      >
                        {left === 0 ? 'Show less' : `+${left} more`}
                        <span className="cc-sr"> on {formatDate(date)}</span>
                      </button>
                    ) : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
