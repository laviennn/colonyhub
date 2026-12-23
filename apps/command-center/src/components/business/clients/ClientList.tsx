'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { formatWhatsappDisplay } from '@colonyhub/content/business';
import type { Person } from '@colonyhub/db';
import {
  EmptyState,
  formatDay,
  LimitNote,
  RefusalAlert,
  SearchField,
  SidePanel,
  useFilteredList,
  useNotice,
  useSteps,
  type ListData,
} from '../shared';
import { AnonymizePanel } from './AnonymizePanel';
import { ClientForm } from './ClientForm';
import { ClientTabs } from './ClientsHead';
import { CLIENT_STAGE_LABELS } from './labels';
import { ClientStageBadge } from './parts';
import type { ClientAccess, ClientItem } from './types';

const ROWS_PER_STEP = 50;
const FILTERS = ['q', 'stage', 'inactive'] as const;
/** The months the privacy policy promises. The server works out the date. */
const INACTIVE = '12';

export function ClientList({
  initial,
  people,
  today,
  access,
}: {
  initial: ListData<ClientItem>;
  people: Person[];
  today: string;
  access: ClientAccess;
}) {
  const list = useFilteredList('/api/business/clients', initial, FILTERS);
  const { items, filters, setFilter } = list;
  const { visible, more } = useSteps(items, ROWS_PER_STEP);
  const [isAdding, setIsAdding] = useState(false);
  const [removing, setRemoving] = useState<ClientItem | null>(null);
  const router = useRouter();
  const notify = useNotice();
  const isInactive = filters.inactive === INACTIVE;
  // Only the rows that answer this filter may be called inactive and offered for erasing.
  const showsInactive = list.shown.inactive === INACTIVE;

  const choose = (stage: string, inactive = '') => {
    setFilter('stage', stage);
    setFilter('inactive', inactive);
  };

  return (
    <>
      <div className="cc-toolbar">
        <ClientTabs current="klien" />
        <div className="cc-toolbar-filters" role="search" aria-label="Search clients">
          <SearchField
            label="Search clients"
            placeholder="Search name, email, number"
            value={filters.q}
            onChange={(value) => setFilter('q', value)}
          />
          {access.create ? (
            <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setIsAdding(true)}>
              + Add client
            </button>
          ) : null}
        </div>
      </div>

      <div role="group" aria-label="Filter clients" className="cc-filters">
        <button type="button" className="cc-pill" aria-pressed={!filters.stage && !isInactive} onClick={() => choose('')}>
          All
        </button>
        {Object.entries(CLIENT_STAGE_LABELS).map(([stage, label]) => (
          <button
            key={stage}
            type="button"
            className="cc-pill"
            aria-pressed={filters.stage === stage}
            onClick={() => choose(stage)}
          >
            {label}
          </button>
        ))}
        <button type="button" className="cc-pill" aria-pressed={isInactive} onClick={() => choose('', INACTIVE)}>
          No activity for 12 months
        </button>
      </div>

      {showsInactive ? (
        <p className="cc-alert">
          They were never a client and have had no activity for 12 months or longer. The colonyhub privacy policy promises that their personal data is deleted.
        </p>
      ) : null}

      <div aria-busy={list.loading} className="cc-stack">
        <p role="status" className="cc-sr">
          {list.loading ? 'Loading…' : list.isFiltered ? `Records found: ${items.length}.` : ''}
        </p>
        {list.error ? (
          <RefusalAlert refusal={list.error} onRetry={list.reload} />
        ) : items.length === 0 ? (
          <EmptyState>
            {list.loading
              ? 'Loading…'
              : isInactive && !filters.q
                ? 'No data needs to be deleted.'
                : list.isFiltered
                  ? 'No clients match.'
                  : 'No clients yet. Leads that you record show here too.'}
          </EmptyState>
        ) : (
          <ul className="cc-list">
            {visible.map((client) => (
              <li key={client.id} className="cc-list-row cc-client-row">
                <div className="cc-list-main">
                  <Link href={`/clients/${client.id}`} className="cc-list-title cc-row-link">
                    {client.name}
                  </Link>
                  <p className="cc-client-contact">{describeContact(client)}</p>
                  <p className="cc-list-meta">
                    <ClientStageBadge stage={client.stage} />
                    <span>{client.openLeads > 0 ? `Open leads: ${client.openLeads}` : 'No open leads'}</span>
                    <span>Last activity {formatDay(client.lastActivityOn, today)}</span>
                  </p>
                </div>
                {showsInactive && access.delete ? (
                  <button type="button" className="cc-btn cc-btn--danger" onClick={() => setRemoving(client)}>
                    Delete personal data<span className="cc-sr"> {client.name}</span>
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {more}
        <LimitNote reached={list.limitReached} count={items.length} />
      </div>

      <SidePanel open={isAdding} onClose={() => setIsAdding(false)} title="Add client">
        <ClientForm
          people={people}
          onCancel={() => setIsAdding(false)}
          onSaved={(client) => {
            setIsAdding(false);
            // Its contacts come next, and those are on its own page.
            router.push(`/clients/${client.id}`);
          }}
        />
      </SidePanel>
      <AnonymizePanel
        client={removing}
        onlyInactive={INACTIVE}
        onClose={() => setRemoving(null)}
        onDone={() => {
          setRemoving(null);
          notify('Personal data deleted.');
        }}
      />
    </>
  );
}

function describeContact({ primaryContact: contact }: ClientItem): string {
  if (!contact) return 'No contact yet';
  const reach = contact.whatsappDigits ? formatWhatsappDisplay(contact.whatsappDigits) : contact.email;
  return reach ? `${contact.name}, ${reach}` : contact.name;
}
