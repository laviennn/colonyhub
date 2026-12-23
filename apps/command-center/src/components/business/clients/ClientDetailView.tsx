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
            Semua klien
          </Link>
          <h1 className="cc-anywhere">{client.name}</h1>
          <p className="cc-list-meta">
            <ClientStageBadge stage={client.stage} />
            <span>Aktivitas terakhir {formatDate(client.lastActivityOn)}</span>
          </p>
        </div>
        {primary ? <ContactLinks contact={primary} name={primary.name} /> : null}
      </div>

      {isAnonymized ? (
        <p className="cc-alert">Data pribadi klien ini sudah dihapus. Yang tersisa hanya untuk statistik.</p>
      ) : null}
      {!isAnonymized && client.stage === 'arsip' && client.enteredAsClient ? (
        <p className="cc-alert">
          Klien ini tercatat sebagai bekas klien, jadi tidak muncul di &ldquo;Tanpa aktivitas 12 bulan&rdquo;. Jika itu
          keliru, ubah dulu tahapnya ke Prospek.
        </p>
      ) : null}

      <section className="cc-card cc-stack" aria-labelledby="client-summary">
        <div className="cc-section-head">
          <h2 id="client-summary" className="cc-card-title">
            Ringkasan
          </h2>
          {access.edit ? (
            <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setIsEditing(true)}>
              Ubah klien
            </button>
          ) : null}
        </div>
        <dl className="cc-facts cc-facts--wide">
          <Fact term="Jenis">{CLIENT_KIND_LABELS[client.kind]}</Fact>
          <Fact term="Bidang usaha">{client.industry}</Fact>
          <Fact term="Website">
            {client.website ? (
              <a href={client.website} target="_blank" rel="noreferrer" className="cc-text-link">
                {client.website}
                <span className="cc-sr"> (tab baru)</span>
              </a>
            ) : null}
          </Fact>
          <Fact term="Sumber pertama">
            {[SOURCE_LABELS[client.firstSource], client.firstSourceDetail].filter(Boolean).join(': ')}
          </Fact>
          <Fact term="Bahasa dokumen">{LOCALE_LABELS[client.locale]}</Fact>
          <Fact term="Penanggung jawab">{client.ownerId ? ownerName(people, client.ownerId) : null}</Fact>
          <Fact term="Nama di tagihan">{client.billingName}</Fact>
          <Fact term="Alamat tagihan">{client.billingAddress}</Fact>
          <Fact term="NPWP">{client.taxId}</Fact>
          <Fact term="Catatan">{client.notes}</Fact>
        </dl>
      </section>

      <section className="cc-card cc-stack" aria-labelledby="client-contacts">
        <div className="cc-section-head">
          <h2 id="client-contacts" className="cc-card-title">
            Kontak
          </h2>
          {access.create ? (
            <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setContact('new')}>
              + Tambah kontak
            </button>
          ) : null}
        </div>
        {contacts.length === 0 ? (
          <EmptyState>Belum ada kontak.</EmptyState>
        ) : (
          <ul className="cc-list">
            {contacts.map((item) => (
              <li key={item.id} className="cc-list-row cc-client-row">
                <div className="cc-list-main">
                  <p className="cc-list-title">{item.name}</p>
                  <p className="cc-anywhere">
                    {[item.roleTitle, item.whatsappDigits && formatWhatsappDisplay(item.whatsappDigits), item.email]
                      .filter(Boolean)
                      .join(', ') || 'Belum ada nomor atau email'}
                  </p>
                  {item.isPrimary || item.isBilling ? (
                    <p className="cc-list-meta">
                      {item.isPrimary ? <span className="cc-badge">Kontak utama</span> : null}
                      {item.isBilling ? <span className="cc-badge">Tagihan</span> : null}
                    </p>
                  ) : null}
                </div>
                <div className="cc-actions">
                  <ContactLinks contact={item} name={item.name} />
                  {access.edit ? (
                    <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setContact(item)}>
                      Ubah<span className="cc-sr"> kontak {item.name}</span>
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
          Peluang
        </h2>
        {leads.length === 0 ? (
          <EmptyState>Belum ada peluang yang tercatat.</EmptyState>
        ) : (
          <ul className="cc-list">
            {leads.map((lead) => (
              <li key={lead.id} className="cc-list-row cc-client-row">
                <div className="cc-list-main">
                  <p className="cc-list-title">{lead.title}</p>
                  <p className="cc-list-meta">
                    <LeadStageBadge stage={lead.stage} />
                    <span>Masuk {formatDate(lead.receivedOn)}</span>
                    {isClosedLeadStage(lead.stage) ? null : <FollowUp date={lead.nextActionOn} today={today} />}
                  </p>
                </div>
                <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setLeadId(lead.id)}>
                  Buka<span className="cc-sr"> peluang {lead.title}</span>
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
            Hapus data pribadi
          </h2>
          <p className="cc-ss-muted">
            Untuk orang yang memintanya, atau prospek tanpa aktivitas selama 12 bulan. Tidak bisa dibatalkan.
          </p>
          <div className="cc-actions">
            <button type="button" className="cc-btn cc-btn--danger" onClick={() => setIsRemoving(true)}>
              Hapus data pribadi
            </button>
          </div>
        </section>
      ) : null}

      <SidePanel open={isEditing} onClose={() => setIsEditing(false)} title="Ubah klien">
        <ClientForm
          client={client}
          people={people}
          onCancel={() => setIsEditing(false)}
          onSaved={() => {
            setIsEditing(false);
            notify('Data klien tersimpan.');
          }}
        />
      </SidePanel>
      <SidePanel
        open={contact !== null}
        onClose={() => setContact(null)}
        title={contact === 'new' ? 'Tambah kontak' : 'Ubah kontak'}
      >
        {contact ? (
          <ContactForm
            clientId={client.id}
            contact={contact === 'new' ? undefined : contact}
            onCancel={() => setContact(null)}
            onSaved={() => {
              setContact(null);
              notify('Kontak tersimpan.');
            }}
          />
        ) : null}
      </SidePanel>
      <SidePanel open={openedLead !== undefined} onClose={() => setLeadId(null)} title="Peluang">
        {openedLead ? (
          <LeadDetail key={openedLead.id} leadId={openedLead.id} people={people} today={today} access={access} />
        ) : null}
      </SidePanel>
      <AnonymizePanel
        client={isRemoving ? client : null}
        onClose={() => setIsRemoving(false)}
        onDone={() => {
          setIsRemoving(false);
          notify('Data pribadi sudah dihapus.');
        }}
      />
    </>
  );
}
