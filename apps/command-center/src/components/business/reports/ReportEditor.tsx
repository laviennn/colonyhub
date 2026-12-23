'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import {
  REPORT_READING_LIMIT,
  reportReadingMinutes,
  type Period,
  type ReportContent,
  type ReportMetric,
} from '@colonyhub/content/business';
import type { ReportDetail, ReportRecord } from '@colonyhub/db';
import { ConfirmDialog } from '../proposals/ConfirmDialog';
import { ReviewLinkDialog } from '../proposals/ReviewLink';
import type { LinkTarget } from '../proposals/link-maker';
import type { AsJson } from '../proposals/types';
import {
  formatPeriod,
  LeaveGuard,
  RecordFormView,
  SelectField,
  TextAreaField,
  useNotice,
  useRecordForm,
} from '../shared';
import { LinkPanel } from '../showcase/LinkPanel';
import { fromRows, ListRows, sameRows, toRows } from '../showcase/ListRows';
import { monthOptions, ReportStatusBadge } from './ReportList';

type Detail = AsJson<ReportDetail>;
type Values = {
  projectId: string;
  period: string;
  metrics: string[];
  result: string;
  cause: string;
  nextSteps: string[];
};

const metricRows = (metrics: readonly ReportMetric[]) =>
  toRows(metrics.map(({ label, value, previous, source }) => ({ label, value, previous: previous ?? '', source })));

const valuesOf = ({ projectId, period, contentJson }: Pick<Detail['report'], 'projectId' | 'period' | 'contentJson'>): Values => ({
  projectId,
  period,
  metrics: metricRows(contentJson.metrics),
  result: contentJson.result,
  cause: contentJson.cause,
  nextSteps: toRows(contentJson.nextSteps.map((text) => ({ text }))),
});

const contentOf = ({ metrics, result, cause, nextSteps }: Values): ReportContent => ({
  metrics: fromRows<Record<keyof ReportMetric, string>>(metrics),
  result,
  cause,
  nextSteps: fromRows<{ text: string }>(nextSteps).map(({ text }) => text),
});

const isSame = (a: Values, b: Values) =>
  a.period === b.period &&
  a.result === b.result &&
  a.cause === b.cause &&
  sameRows(a.metrics, b.metrics) &&
  sameRows(a.nextSteps, b.nextSteps);

const showRow = (text: string) => Object.values(fromRows([text])[0]!).filter(Boolean).join(', ') || '(kosong)';

/** One report: write what the numbers mean, then give the client a link to read it. */
export function ReportEditor({
  detail: { report, clientName, projectName, links },
  suggestions,
  lastMonth,
  webUrl,
  access,
}: {
  detail: Detail;
  /** Numbers that colonyhub already has for this month. */
  suggestions: ReportMetric[];
  lastMonth: Period;
  webUrl: string;
  access: { edit: boolean; publish: boolean; delete: boolean };
}) {
  const notify = useNotice();
  const [refused, setRefused] = useState<Record<string, string>>({});
  const [target, setTarget] = useState<LinkTarget | null>(null);
  const [dialog, setDialog] = useState<'delete' | 'change' | null>(null);
  const [isGone, setIsGone] = useState(false);
  const url = `/api/business/reports/${report.id}`;
  const form = useRecordForm<Values, AsJson<ReportRecord>>({
    fields: {
      projectId: { label: 'Proyek' },
      period: { label: 'Bulan', show: formatPeriod },
      metrics: { label: 'Angka', show: showRow, isLong: true },
      result: { label: 'Hasil' },
      cause: { label: 'Penyebab' },
      nextSteps: { label: 'Langkah berikutnya', show: showRow, isLong: true },
    },
    values: valuesOf(report),
    revision: report.revision,
    url,
    toBody: ({ projectId, period, ...values }) => ({ projectId, period, ...contentOf({ projectId, period, ...values }) }),
    latest: { url, read: ({ report: latest }: Detail) => ({ values: valuesOf(latest), revision: latest.revision }) },
    onSaved: (next, sent) => {
      form.accept(valuesOf(next), next.revision, sent);
      setRefused({});
      notify('Laporan tersimpan.');
    },
  });
  const { values, stored } = form;
  const isDirty = !isSame(values, stored) && !isGone;
  const latest = useRef(values);
  latest.current = values;

  // Sharing changes the revision too, and there is nothing typed here that it could replace.
  const { accept, revision } = form;
  useEffect(() => {
    if (report.revision <= revision! || isDirty || form.busy) return;
    accept(valuesOf(report), report.revision, latest.current);
  }, [report, revision, isDirty, form.busy, accept]);

  const isShared = report.status === 'dibagikan';
  const minutes = reportReadingMinutes(contentOf(values));
  const issues = { ...refused, ...form.issues };
  const name = `${formatPeriod(report.period)}, ${projectName}`;
  const added = suggestions.filter(
    ({ label, value, source }) => !fromRows<ReportMetric & Record<string, string>>(values.metrics).some((row) => row.label === label && row.value === value && row.source === source),
  );

  return (
    <>
      <div className="cc-page-head cc-client-head">
        <div>
          <Link href="/reports" className="cc-text-link">
            Semua laporan
          </Link>
          <h1 className="cc-anywhere">{name}</h1>
          <div className="cc-list-meta">
            <ReportStatusBadge status={report.status} />
            <span className="cc-anywhere">{clientName}</span>
            <span>Dibaca sekitar {minutes} menit</span>
          </div>
        </div>
        <div className="cc-actions">
          <Link href={`/reports/${report.id}/print`} className="cc-btn cc-btn--ghost">
            Cetak
          </Link>
          {!isShared && access.publish ? (
            <button
              type="button"
              className="cc-btn cc-btn--lime"
              aria-disabled={isDirty}
              onClick={() =>
                isDirty
                  ? notify('Simpan dulu perubahannya, lalu bagikan.')
                  : setTarget({ reportId: report.id, revision: form.revision! })
              }
            >
              Bagikan ke klien…
            </button>
          ) : null}
          {!isShared && access.delete ? (
            <button type="button" className="cc-btn cc-btn--danger" onClick={() => setDialog('delete')}>
              Hapus draft
            </button>
          ) : null}
        </div>
      </div>

      {minutes > REPORT_READING_LIMIT ? (
        <p className="cc-alert" role="status">
          Laporan ini butuh sekitar {minutes} menit untuk dibaca. Ringkas supaya klien selesai dalam {REPORT_READING_LIMIT} menit.
        </p>
      ) : null}
      {isShared && access.edit ? (
        <p className="cc-alert">Laporan ini sudah dibagikan. Jika diubah, tautan klien ditutup dan laporan perlu dibagikan lagi.</p>
      ) : null}
      {Object.keys(refused).length > 0 ? (
        <p role="alert" className="cc-alert cc-alert--error">
          Laporan belum bisa dibagikan. Lengkapi bagian yang ditandai, lalu simpan.
        </p>
      ) : null}

      <LinkPanel
        links={links}
        isReadOnly
        canManage={access.publish}
        canRenew={isShared}
        onReissue={(linkId) => setTarget({ linkId })}
      />

      {access.edit ? (
        <div className="cc-card">
          <RecordFormView
            form={{ ...form, issues, submit: async () => (isShared ? setDialog('change') : form.submit()) }}
            label="Isi laporan"
            submitLabel="Simpan laporan"
            note={
              <p className="cc-save-note" role="status">
                {isDirty ? 'Ada perubahan yang belum disimpan' : 'Semua perubahan tersimpan'}
              </p>
            }
          >
            <SelectField form={form} name="period" options={monthOptions(lastMonth, report.period)} />
            <section className="cc-stack cc-stack--tight" aria-labelledby="report-metrics">
              <h2 id="report-metrics" className="cc-card-title">
                Angka
              </h2>
              <p className="cc-ss-muted">Tulis sumber setiap angka, misalnya &quot;GA4, 1 sampai 31 Januari 2027&quot;.</p>
              {added.length > 0 ? (
                <div className="cc-actions">
                  <button
                    type="button"
                    className="cc-btn cc-btn--ghost"
                    onClick={() => form.set('metrics', [...values.metrics, ...metricRows(added)])}
                  >
                    Tambahkan {added.length} angka yang sudah tercatat
                  </button>
                </div>
              ) : null}
              <ListRows
                name="metrics"
                rowName="Angka"
                addLabel="Tambah angka"
                columns={[
                  { name: 'label', label: 'Nama', max: 120 },
                  { name: 'value', label: 'Bulan ini', max: 60 },
                  { name: 'previous', label: 'Bulan sebelumnya (opsional)', max: 60 },
                  { name: 'source', label: 'Sumber dan rentang tanggal', max: 200 },
                ]}
                value={values.metrics}
                issues={issues}
                max={30}
                onChange={(rows) => form.set('metrics', rows)}
              />
            </section>
            <TextAreaField form={{ ...form, issues }} name="result" rows={6} hint="Apa yang berubah bulan ini." />
            <TextAreaField form={{ ...form, issues }} name="cause" rows={6} hint="Mengapa itu terjadi, sejauh yang bisa dibuktikan." />
            <section className="cc-stack cc-stack--tight" aria-labelledby="report-steps">
              <h2 id="report-steps" className="cc-card-title">
                Langkah berikutnya
              </h2>
              <ListRows
                name="nextSteps"
                rowName="Langkah"
                addLabel="Tambah langkah"
                columns={[{ name: 'text', label: 'Langkah', max: 400 }]}
                value={values.nextSteps}
                issues={issues}
                max={20}
                onChange={(rows) => form.set('nextSteps', rows)}
              />
            </section>
          </RecordFormView>
        </div>
      ) : (
        <ReportText content={contentOf(stored)} />
      )}

      <ReviewLinkDialog
        target={target}
        subject="report"
        title={target && 'linkId' in target ? 'Buat tautan baru' : 'Bagikan ke klien'}
        submitLabel={target && 'linkId' in target ? 'Buat tautan baru' : 'Bagikan dan buat tautan'}
        webUrl={webUrl}
        locale={report.locale}
        whatsappDigits={null}
        onClose={() => setTarget(null)}
        onDone={() => setRefused({})}
        onRefused={({ code, issues: missing }) => {
          if (code !== 'report_incomplete') return false;
          setTarget(null);
          setRefused(missing);
          return true;
        }}
      >
        {target && 'linkId' in target ? (
          <p>Tautan lama berhenti berlaku. Isi laporan tidak berubah.</p>
        ) : (
          <p>
            Tautan untuk <strong className="cc-anywhere">{clientName}</strong> dibuat dan bisa dibaca selama 90 hari. Anda
            sendiri yang mengirimkannya.
          </p>
        )}
      </ReviewLinkDialog>
      <ConfirmDialog
        open={dialog === 'change'}
        title="Simpan perubahan"
        submitLabel="Simpan dan tutup tautan"
        onClose={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          void form.submit();
        }}
      >
        <p>Klien tidak bisa lagi membuka laporan lewat tautan yang sekarang. Bagikan lagi setelah perubahannya selesai.</p>
      </ConfirmDialog>
      <DeleteDraft
        open={dialog === 'delete'}
        name={name}
        url={`${url}/delete`}
        revision={form.revision!}
        onClose={() => setDialog(null)}
        onGone={() => setIsGone(true)}
      />
      <LeaveGuard when={isDirty} />
    </>
  );
}

function DeleteDraft({
  open,
  name,
  url,
  revision,
  onClose,
  onGone,
}: {
  open: boolean;
  name: string;
  url: string;
  revision: number;
  onClose: () => void;
  onGone: () => void;
}) {
  return (
    <ConfirmDialog
      open={open}
      title="Hapus draft"
      submitLabel="Hapus draft"
      isDanger
      mutation={{ method: 'POST', url, body: { expectedRevision: revision } }}
      onClose={onClose}
      onDone={() => {
        onGone();
        // A full load, because this page refreshes itself after a change and its report is gone.
        window.location.assign('/reports');
      }}
    >
      <p>Draft {name} dihapus dan tidak bisa dikembalikan.</p>
    </ConfirmDialog>
  );
}

function ReportText({ content: { metrics, result, cause, nextSteps } }: { content: ReportContent }) {
  return (
    <section className="cc-card cc-stack" aria-label="Isi laporan">
      {metrics.length > 0 ? (
        <dl className="cc-facts cc-facts--wide">
          {metrics.map(({ label, value, previous, source }, index) => (
            <div key={index}>
              <dt>{label}</dt>
              <dd>
                {value}
                {previous ? `, sebelumnya ${previous}` : ''}
                <p className="cc-ss-muted">Sumber: {source || 'belum diisi'}</p>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {(
        [
          ['Hasil', result],
          ['Penyebab', cause],
        ] as const
      ).map(([title, text]) => (
        <div key={title}>
          <h2 className="cc-card-title">{title}</h2>
          <p className="cc-multiline">{text || 'Belum diisi.'}</p>
        </div>
      ))}
      <div>
        <h2 className="cc-card-title">Langkah berikutnya</h2>
        {nextSteps.length === 0 ? <p>Belum diisi.</p> : null}
        <ul className="cc-bullets">
          {nextSteps.map((step, index) => (
            <li key={index}>{step}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
