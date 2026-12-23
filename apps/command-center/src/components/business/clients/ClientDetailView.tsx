'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { formatWhatsappDisplay, isClosedLeadStage } from '@colonyhub/content/business';
import type { Person } from '@colonyhub/db';
import { EmptyState, Fact, formatDate, LOCALE_LABELS, SidePanel, SOURCE_LABELS, useNotice } from '../shared';
import { InvoiceSection } from '../finance/InvoiceList';
import type { InvoiceItem } from '../finance/types';
import { ProposalSection } from '../proposals/ProposalSection';
import type { ProposalItem } from '../proposals/types';
import { AccessSection } from './AccessSection';
import { AnonymizePanel } from './AnonymizePanel';
import { ClientForm } from './ClientForm';
import { ContactForm } from './ContactForm';
import { CLIENT_KIND_LABELS } from './labels';
import { LeadDetail } from './LeadDetail';
import { ownerName } from './owners';
import { ClientStageBadge, ContactLinks, FollowUp, LeadStageBadge } from './parts';
import { RenewalSection } from './Renewals';
import type { ClientAccess, ClientView, ContactView, ContractItem } from './types';

const READ_ONLY: ClientAccess = { create: false, edit: false, delete: false, createProposal: false, createInvoice: false };

/**
 * One client with everything that belongs to it. A later module adds its own section here, as a
 * component that gets its part of the data from the page.
 */
export function ClientDetailView({
  detail: { client, contacts, leads, renewals, accessRecords },
  isAnonymized,
  people,
  today,
  contracts,
  proposals,
  invoices,
  work,
  access: granted,
}: {
  detail: ClientView;
  isAnonymized: boolean;
  people: Person[];
  today: string;
  contracts: ContractItem[];
  /** Null for someone who may not see proposals. */
  proposals: ProposalItem[] | null;
  /** Null for someone who may not see Finance. */
  invoices: InvoiceItem[] | null;
  /** Its projects, content and reports. */
  work: ReactNode;
  access: ClientAccess;
}) {
  // Nothing can be written to an anonymized client, whoever asks.
  const access = isAnonymized ? READ_ONLY : granted;
  const [isEditing, setIsEditing] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [contact, setContact] = useState<ContactView | 'new' | null>(null);
  const [leadId, setLeadId] = useState<string | null>(null);
  const notify = useNotice();
  const primary = contacts.find(({ isPrimary }) => isPrimary);
  const openedLead = leads.find(({ id }) => id === leadId);

  return (
    <>
      <div className="cc-page-head cc-client-head">
        <div>
          <Link href="/clients?bagian=klien" className="cc-text-link">
            All clients
          </Link>
          <h1 className="cc-anywhere">{client.name}</h1>
          <p className="cc-list-meta">
            <ClientStageBadge stage={client.stage} />
            <span>Last activity {formatDate(client.lastActivityOn)}</span>
          </p>
        </div>
        {primary ? <ContactLinks contact={primary} name={primary.name} /> : null}
      </div>

      {isAnonymized ? (
        <p className="cc-alert">The personal data of this client has been deleted. What is left is only for statistics.</p>
      ) : null}
      {!isAnonymized && client.stage === 'arsip' && client.enteredAsClient ? (
        <p className="cc-alert">
          This client is recorded as a past client, so it does not show under &ldquo;No activity for 12 months&rdquo;. If that is wrong, change the stage to Lead first.
        </p>
      ) : null}

      <section className="cc-card cc-stack" aria-labelledby="client-summary">
        <div className="cc-section-head">
          <h2 id="client-summary" className="cc-card-title">
            Summary
          </h2>
          {access.edit ? (
            <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setIsEditing(true)}>
              Edit client
            </button>
          ) : null}
        </div>
        <dl className="cc-facts cc-facts--wide">
          <Fact term="Type">{CLIENT_KIND_LABELS[client.kind]}</Fact>
          <Fact term="Industry">{client.industry}</Fact>
          <Fact term="Website">
            {client.website ? (
              <a href={client.website} target="_blank" rel="noreferrer" className="cc-text-link">
                {client.website}
                <span className="cc-sr"> (new tab)</span>
              </a>
            ) : null}
          </Fact>
          <Fact term="First source">
            {[SOURCE_LABELS[client.firstSource], client.firstSourceDetail].filter(Boolean).join(': ')}
          </Fact>
          <Fact term="Document language">{LOCALE_LABELS[client.locale]}</Fact>
          <Fact term="Owner">{client.ownerId ? ownerName(people, client.ownerId) : null}</Fact>
          <Fact term="Billing name">{client.billingName}</Fact>
          <Fact term="Billing address">{client.billingAddress}</Fact>
          <Fact term="NPWP">{client.taxId}</Fact>
          <Fact term="Notes">{client.notes}</Fact>
        </dl>
      </section>

      <section className="cc-card cc-stack" aria-labelledby="client-contacts">
        <div className="cc-section-head">
          <h2 id="client-contacts" className="cc-card-title">
            Contacts
          </h2>
          {access.create ? (
            <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setContact('new')}>
              + Add contact
            </button>
          ) : null}
        </div>
        {contacts.length === 0 ? (
          <EmptyState>No contacts yet.</EmptyState>
        ) : (
          <ul className="cc-list">
            {contacts.map((item) => (
              <li key={item.id} className="cc-list-row cc-client-row">
                <div className="cc-list-main">
                  <p className="cc-list-title">{item.name}</p>
                  <p className="cc-anywhere">
                    {[item.roleTitle, item.whatsappDigits && formatWhatsappDisplay(item.whatsappDigits), item.email]
                      .filter(Boolean)
                      .join(', ') || 'No number or email yet'}
                  </p>
                  {item.isPrimary || item.isBilling ? (
                    <p className="cc-list-meta">
                      {item.isPrimary ? <span className="cc-badge">Main contact</span> : null}
                      {item.isBilling ? <span className="cc-badge">Billing</span> : null}
                    </p>
                  ) : null}
                </div>
                <div className="cc-actions">
                  <ContactLinks contact={item} name={item.name} />
                  {access.edit ? (
                    <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setContact(item)}>
                      Edit<span className="cc-sr"> contact {item.name}</span>
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="cc-card cc-stack" aria-labelledby="client-leads">
        <h2 id="client-leads" className="cc-card-title">
          Leads
        </h2>
        {leads.length === 0 ? (
          <EmptyState>No leads recorded yet.</EmptyState>
        ) : (
          <ul className="cc-list">
            {leads.map((lead) => (
              <li key={lead.id} className="cc-list-row cc-client-row">
                <div className="cc-list-main">
                  <p className="cc-list-title">{lead.title}</p>
                  <p className="cc-list-meta">
                    <LeadStageBadge stage={lead.stage} />
                    <span>Received {formatDate(lead.receivedOn)}</span>
                    {isClosedLeadStage(lead.stage) ? null : <FollowUp date={lead.nextActionOn} today={today} />}
                  </p>
                </div>
                <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setLeadId(lead.id)}>
                  Open<span className="cc-sr"> lead {lead.title}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {proposals ? (
        <ProposalSection clientId={client.id} items={proposals} canCreate={access.createProposal} />
      ) : null}

      {work}

      {invoices ? (
        <InvoiceSection clientId={client.id} items={invoices} today={today} canCreate={access.createInvoice} />
      ) : null}

      <RenewalSection
        clientId={client.id}
        items={renewals.map((renewal) => ({ ...renewal, clientName: client.name }))}
        contracts={contracts}
        today={today}
        access={access}
      />

      <AccessSection clientId={client.id} records={accessRecords} access={access} />

      {access.delete ? (
        <section className="cc-card cc-stack" aria-labelledby="client-remove">
          <h2 id="client-remove" className="cc-card-title">
            Delete personal data
          </h2>
          <p className="cc-ss-muted">
            For someone who asks for it, or a lead with no activity for 12 months. This cannot be undone.
          </p>
          <div className="cc-actions">
            <button type="button" className="cc-btn cc-btn--danger" onClick={() => setIsRemoving(true)}>
              Delete personal data
            </button>
          </div>
        </section>
      ) : null}

      <SidePanel open={isEditing} onClose={() => setIsEditing(false)} title="Edit client">
        <ClientForm
          client={client}
          people={people}
          onCancel={() => setIsEditing(false)}
          onSaved={() => {
            setIsEditing(false);
            notify('Client saved.');
          }}
        />
      </SidePanel>
      <SidePanel
        open={contact !== null}
        onClose={() => setContact(null)}
        title={contact === 'new' ? 'Add contact' : 'Edit contact'}
      >
        {contact ? (
          <ContactForm
            clientId={client.id}
            contact={contact === 'new' ? undefined : contact}
            onCancel={() => setContact(null)}
            onSaved={() => {
              setContact(null);
              notify('Contact saved.');
            }}
          />
        ) : null}
      </SidePanel>
      <SidePanel open={openedLead !== undefined} onClose={() => setLeadId(null)} title="Lead">
        {openedLead ? (
          <LeadDetail key={openedLead.id} leadId={openedLead.id} people={people} today={today} access={access} />
        ) : null}
      </SidePanel>
      <AnonymizePanel
        client={isRemoving ? client : null}
        onClose={() => setIsRemoving(false)}
        onDone={() => {
          setIsRemoving(false);
          notify('Personal data deleted.');
        }}
      />
    </>
  );
}
