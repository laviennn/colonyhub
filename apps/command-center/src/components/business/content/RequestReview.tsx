'use client';

import { useState } from 'react';
import { MAX_CONTENT_PER_LINK } from '@colonyhub/content/business';
import { ReviewLinkDialog } from '../proposals/ReviewLink';
import { Choices, formatDay } from '../shared';
import { RESEND } from './parts';
import type { CalendarClient, ContentItem } from './types';

/** What can go to the client: work in progress, and what waits for the client already. */
export const isSendable = ({ status }: ContentItem) => status === 'dikerjakan' || status === 'menunggu_klien';
/** What still has to go: a link that works needs no other one. */
const isUnsent = ({ status, needsResend }: ContentItem) => status === 'dikerjakan' || needsResend;

/** The button that sends the content on the screen to the client, and the dialog that shows the link. */
export function RequestReview({
  client,
  items,
  today,
  webUrl,
}: {
  client: CalendarClient;
  items: ContentItem[];
  today: string;
  webUrl: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const sendable = items.filter(isSendable);
  const unsent = sendable.filter(isUnsent);
  const count = chosen.length;
  const problem =
    count === 0
      ? 'Choose at least one item.'
      : count > MAX_CONTENT_PER_LINK
        ? `At most ${MAX_CONTENT_PER_LINK} items in one link.`
        : null;

  return (
    <div className="cc-card cc-section-head">
      <p>
        {unsent.length > 0
          ? `Items of ${client.name} not sent to the client yet: ${unsent.length}.`
          : 'Nothing in this list needs to be sent to the client.'}
      </p>
      {sendable.length > 0 ? (
        <button
          type="button"
          className="cc-btn cc-btn--navy"
          onClick={() => {
            setChosen(unsent.slice(0, MAX_CONTENT_PER_LINK).map(({ id }) => id));
            setIsOpen(true);
          }}
        >
          {unsent.length > 0 ? `Send for approval (${unsent.length})` : 'Send again for approval'}
        </button>
      ) : null}
      <ReviewLinkDialog
        target={isOpen ? { chosenContent: () => ({ clientId: client.id, itemIds: chosen }) } : null}
        subject="content"
        title="Send for approval"
        submitLabel={problem ? 'Create link' : `Create link (${count})`}
        canSubmit={problem === null}
        webUrl={webUrl}
        locale={client.locale}
        whatsappDigits={client.whatsappDigits}
        onClose={() => setIsOpen(false)}
      >
        <p>The client opens one link, then approves each item or asks for changes. The link is valid for 14 days.</p>
        <Choices
          legend="Content to send"
          layout="list"
          options={sendable.map((item) => [item.id, describe(item, today)] as const)}
          value={chosen}
          onChange={setChosen}
          notes={
            <p role="status" className={problem ? 'cc-ss-error' : 'cc-sr'}>
              {problem}
            </p>
          }
        />
      </ReviewLinkDialog>
    </div>
  );
}

const describe = (item: ContentItem, today: string) =>
  [
    item.title,
    item.plannedOn ? formatDay(item.plannedOn, today) : 'not scheduled',
    item.needsResend ? RESEND.toLowerCase() : item.status === 'menunggu_klien' && 'already sent',
  ]
    .filter(Boolean)
    .join(' · ');
