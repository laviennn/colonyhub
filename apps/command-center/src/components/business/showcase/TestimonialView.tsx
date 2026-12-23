'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { TestimonialDetail } from '@colonyhub/db';
import type { LinkTarget } from '../proposals/link-maker';
import { ReviewLinkDialog } from '../proposals/ReviewLink';
import type { AsJson } from '../proposals/types';
import { Fact, formatMoment, RecordFormView, SidePanel, TextAreaField, UNIT_LABELS, useNotice, useRecordForm } from '../shared';
import { TESTIMONIAL_STATUS_BADGES, TESTIMONIAL_STATUS_LABELS } from './labels';
import { LinkPanel } from './LinkPanel';
import { WithdrawDialog } from './WithdrawDialog';

type Detail = AsJson<TestimonialDetail>;

/** One quote. colonyhub decides whether it is shown, and can add a translation, but never changes it. */
export function TestimonialView({
  detail: { testimonial, clientName, projectName, links },
  webUrl,
  access,
}: {
  detail: Detail;
  webUrl: string;
  access: { publish: boolean; withdraw: boolean };
}) {
  const { id, status, quote, translation, personName, personRole, units, consentAt, withdrawReason, locale } = testimonial;
  const notify = useNotice();
  const [dialog, setDialog] = useState<'publish' | 'withdraw' | null>(null);
  const [target, setTarget] = useState<LinkTarget | null>(null);
  const isPublished = status === 'terbit';
  return (
    <>
      <div className="cc-page-head cc-client-head">
        <div>
          <Link href="/portfolio?tab=testimoni" className="cc-text-link">
            All testimonials
          </Link>
          <h1 className="cc-anywhere">{clientName}</h1>
          <div className="cc-list-meta">
            <span className={`cc-badge ${TESTIMONIAL_STATUS_BADGES[status]}`}>{TESTIMONIAL_STATUS_LABELS[status]}</span>
            {projectName ? <span className="cc-anywhere">{projectName}</span> : null}
          </div>
        </div>
        <div className="cc-actions">
          {access.publish && (status === 'diterima' || isPublished) ? (
            <button type="button" className={`cc-btn ${isPublished ? 'cc-btn--ghost' : 'cc-btn--lime'}`} onClick={() => setDialog('publish')}>
              {isPublished ? 'Edit translation' : 'Publish…'}
            </button>
          ) : null}
          {access.withdraw && status !== 'ditarik' ? (
            <button type="button" className="cc-btn cc-btn--danger" onClick={() => setDialog('withdraw')}>
              {isPublished ? 'Take off the site' : 'Cancel'}
            </button>
          ) : null}
        </div>
      </div>
      {withdrawReason ? <p className="cc-alert">Reason taken off the site: {withdrawReason}</p> : null}
      <section className="cc-card cc-stack" aria-labelledby="testimonial-quote">
        <h2 id="testimonial-quote" className="cc-card-title">
          Quote
        </h2>
        {quote ? (
          <p className="cc-multiline" lang={locale}>
            {quote}
          </p>
        ) : (
          <p className="cc-ss-muted">{status === 'diminta' ? 'The client has not answered yet.' : 'There is no quote.'}</p>
        )}
        <dl className="cc-facts cc-facts--wide">
          {personName ? <Fact term="Name">{personName}</Fact> : null}
          {personRole ? <Fact term="Job title">{personRole}</Fact> : null}
          <Fact term="Units">{units.map((unit) => UNIT_LABELS[unit]).join(', ')}</Fact>
          {consentAt ? <Fact term="Approved by client">{formatMoment(consentAt)}</Fact> : null}
          {translation ? <Fact term="Translation">{translation}</Fact> : null}
        </dl>
      </section>
      <LinkPanel
        links={links}
        canManage={access.publish}
        canRenew={status === 'diminta'}
        onReissue={(linkId) => setTarget({ linkId })}
      />
      <ReviewLinkDialog
        target={target}
        subject="testimonial"
        title="Create new link"
        submitLabel="Create link"
        webUrl={webUrl}
        locale={locale}
        whatsappDigits={null}
        onClose={() => setTarget(null)}
      >
        <p>The old link stops working, and the new link is valid for 30 days.</p>
      </ReviewLinkDialog>
      <SidePanel open={dialog === 'publish'} onClose={() => setDialog(null)} title={isPublished ? 'Edit translation' : 'Publish testimonial'}>
        <PublishForm
          testimonial={testimonial}
          onCancel={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            notify('Testimonial published. The site shows it within a few minutes.');
          }}
        />
      </SidePanel>
      <WithdrawDialog
        open={dialog === 'withdraw'}
        url={`/api/business/testimonials/${id}/withdraw`}
        title={isPublished ? 'Take off the site' : 'Cancel testimonial'}
        onClose={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          notify('Testimonial taken off the site.');
        }}
      >
        This testimonial can no longer be published, and its link is closed. If the client changes their mind, ask for a new testimonial.
      </WithdrawDialog>
    </>
  );
}

function PublishForm({
  testimonial: { id, translation, revision, locale, quote },
  onCancel,
  onSaved,
}: {
  testimonial: Detail['testimonial'];
  onCancel: () => void;
  onSaved: () => void;
}) {
  const form = useRecordForm<{ translation: string }, unknown>({
    fields: { translation: { label: locale === 'id' ? 'English translation' : 'Indonesian translation' } },
    values: { translation: translation ?? '' },
    revision,
    url: `/api/business/testimonials/${id}/publish`,
    toBody: (values) => values,
    onSaved,
  });
  return (
    <RecordFormView
      form={form}
      label="Publish testimonial"
      submitLabel="Publish"
      onCancel={onCancel}
      note={<p className="cc-ss-muted">Shown on the service pages of its units, and on the portfolio page when the client name may be shown.</p>}
    >
      <p className="cc-multiline" lang={locale}>
        {quote}
      </p>
      <TextAreaField
        form={form}
        name="translation"
        optional
        rows={5}
        hint="The original quote stays visible. This translation gets a label."
      />
    </RecordFormView>
  );
}
