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
            Semua testimoni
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
              {isPublished ? 'Ubah terjemahan' : 'Terbitkan…'}
            </button>
          ) : null}
          {access.withdraw && status !== 'ditarik' ? (
            <button type="button" className="cc-btn cc-btn--danger" onClick={() => setDialog('withdraw')}>
              {isPublished ? 'Tarik dari situs' : 'Batalkan'}
            </button>
          ) : null}
        </div>
      </div>
      {withdrawReason ? <p className="cc-alert">Alasan ditarik: {withdrawReason}</p> : null}
      <section className="cc-card cc-stack" aria-labelledby="testimonial-quote">
        <h2 id="testimonial-quote" className="cc-card-title">
          Kutipan
        </h2>
        {quote ? (
          <p className="cc-multiline" lang={locale}>
            {quote}
          </p>
        ) : (
          <p className="cc-ss-muted">{status === 'diminta' ? 'Klien belum menjawab.' : 'Tidak ada kutipan.'}</p>
        )}
        <dl className="cc-facts cc-facts--wide">
          {personName ? <Fact term="Nama">{personName}</Fact> : null}
          {personRole ? <Fact term="Jabatan">{personRole}</Fact> : null}
          <Fact term="Unit">{units.map((unit) => UNIT_LABELS[unit]).join(', ')}</Fact>
          {consentAt ? <Fact term="Disetujui klien">{formatMoment(consentAt)}</Fact> : null}
          {translation ? <Fact term="Terjemahan">{translation}</Fact> : null}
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
        title="Buat tautan baru"
        submitLabel="Buat tautan"
        webUrl={webUrl}
        locale={locale}
        whatsappDigits={null}
        onClose={() => setTarget(null)}
      >
        <p>Tautan lama berhenti berlaku, dan tautan baru berlaku 30 hari.</p>
      </ReviewLinkDialog>
      <SidePanel open={dialog === 'publish'} onClose={() => setDialog(null)} title={isPublished ? 'Ubah terjemahan' : 'Terbitkan testimoni'}>
        <PublishForm
          testimonial={testimonial}
          onCancel={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            notify('Testimoni terbit. Situs memuatnya dalam beberapa menit.');
          }}
        />
      </SidePanel>
      <WithdrawDialog
        open={dialog === 'withdraw'}
        url={`/api/business/testimonials/${id}/withdraw`}
        title={isPublished ? 'Tarik dari situs' : 'Batalkan testimoni'}
        onClose={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          notify('Testimoni ditarik.');
        }}
      >
        Testimoni ini tidak bisa diterbitkan lagi, dan tautannya ditutup. Bila klien berubah pikiran, minta testimoni baru.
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
    fields: { translation: { label: locale === 'id' ? 'Terjemahan Inggris' : 'Terjemahan Indonesia' } },
    values: { translation: translation ?? '' },
    revision,
    url: `/api/business/testimonials/${id}/publish`,
    toBody: (values) => values,
    onSaved,
  });
  return (
    <RecordFormView
      form={form}
      label="Terbitkan testimoni"
      submitLabel="Terbitkan"
      onCancel={onCancel}
      note={<p className="cc-ss-muted">Tampil di halaman layanan unitnya, dan di halaman karya bila nama klien boleh ditampilkan.</p>}
    >
      <p className="cc-multiline" lang={locale}>
        {quote}
      </p>
      <TextAreaField
        form={form}
        name="translation"
        optional
        rows={5}
        hint="Kutipan asli tetap ditampilkan. Terjemahan ini diberi label."
      />
    </RecordFormView>
  );
}
