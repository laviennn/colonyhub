'use client';

import type { PublicContentOfClient } from '@colonyhub/db';
import { ErasePanel, RefusalAlert, useReading } from '../shared';

const REMOVED = [
  'name, all contacts, billing details and notes of the client',
  'the content of leads and all their activities',
  'services and access holders',
  'names of renewals, and their reminders stop',
  'content in the calendar and campaign briefs',
];

/** Says which published work and testimonials leave the site, so nobody confirms what they could not read. */
export function AnonymizePanel({
  client,
  onlyInactive,
  onClose,
  onDone,
}: {
  /** Null keeps it closed. */
  client: { id: string; name: string } | null;
  /** From the list of inactive prospects: the months, so the server refuses anyone who is active again. */
  onlyInactive?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const url = `/api/business/clients/${client?.id}/anonymize`;
  const { data: content, error: unread, reload } = useReading<PublicContentOfClient>(client ? url : null);
  return (
    <ErasePanel
      open={client !== null}
      name={client?.name ?? ''}
      url={url}
      body={{ inactive: onlyInactive }}
      removed={content?.reports ? [...REMOVED, `monthly reports (${content.reports}), including the ones already shared`] : REMOVED}
      kept="The source, stage and dates of leads are kept without a name, for statistics."
      isReady={content !== null && content !== undefined}
      onClose={onClose}
      onDone={onDone}
    >
      {content && content.works.length + content.testimonials.length > 0 ? (
        <div>
          <p className="cc-section-title">Taken off the site, then deleted</p>
          <ul className="cc-bullets">
            {content.works.map(({ title, isPublished }, index) => (
              <li key={`work-${index}`}>
                Portfolio item &ldquo;{title}&rdquo; with its images ({isPublished ? 'published' : 'not published'})
              </li>
            ))}
            {content.testimonials.map(({ personName, isPublished }, index) => (
              <li key={`testimonial-${index}`}>
                Testimonial {personName} ({isPublished ? 'published' : 'not published'})
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {unread ? (
        <RefusalAlert refusal={unread} onRetry={reload} />
      ) : content ? null : (
        <p role="status">Checking portfolio items and testimonials…</p>
      )}
    </ErasePanel>
  );
}
