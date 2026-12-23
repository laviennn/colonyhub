'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { WorkOutcome, WorkText } from '@colonyhub/content/business';
import type { PortfolioDetail } from '@colonyhub/db';
import { ConfirmDialog } from '../proposals/ConfirmDialog';
import type { LinkTarget } from '../proposals/link-maker';
import { ReviewLinkDialog } from '../proposals/ReviewLink';
import type { AsJson } from '../proposals/types';
import {
  ChoiceField,
  Fact,
  formatMoment,
  labelOf,
  LeaveGuard,
  optionsOf,
  readBusiness,
  RecordFormView,
  TextAreaField,
  TextField,
  UNIT_LABELS,
  useNotice,
  useRecordForm,
  type Fields,
  type Stored,
} from '../shared';
import { ImageField, ImageUpload, packImage, readImage } from './ImageFields';
import { WORK_KIND_LABELS, WORK_STATUS_BADGES, WORK_STATUS_LABELS } from './labels';
import { LinkPanel } from './LinkPanel';
import { fromRows, ListRows, sameRows, toRows } from './ListRows';
import { WithdrawDialog } from './WithdrawDialog';

type Detail = AsJson<PortfolioDetail>;
type Language = 'en' | 'id';
type TextName = Exclude<keyof WorkText, 'outcomes'>;
type Values = {
  slug: string;
  clientName: string;
  year: string;
  serviceSlugs: string[];
  /** Empty, or one packed image. */
  heroImage: string;
  gallery: string[];
  permissionNote: string;
} & Record<`body.${Language}.${TextName}`, string> &
  Record<`body.${Language}.outcomes`, string[]>;

const LANGUAGES = ['en', 'id'] as const;
const LANGUAGE_LABELS: Record<Language, string> = { en: 'English', id: 'Indonesian' };
const TEXTS: Record<TextName, { label: string; rows: number }> = {
  title: { label: 'Title', rows: 1 },
  summary: { label: 'Summary', rows: 3 },
  challenge: { label: 'Context', rows: 5 },
  approach: { label: 'Approach', rows: 5 },
  execution: { label: 'What we did', rows: 5 },
};
const TEXT_NAMES = Object.keys(TEXTS) as TextName[];

const showImage = () => 'image';
const showRow = (text: string) => Object.values(fromRows([text])[0]!).filter(Boolean).join(', ') || '(empty)';
const FIELDS = {
  slug: { label: 'Page address' },
  clientName: { label: 'Client name to show' },
  year: { label: 'Year' },
  serviceSlugs: { label: 'Units involved', show: labelOf(UNIT_LABELS) },
  heroImage: { label: 'Main image', show: showImage },
  gallery: { label: 'Gallery', show: showImage, isLong: true },
  permissionNote: { label: 'Permission note' },
  ...Object.fromEntries(
    LANGUAGES.flatMap((language) => [
      ...TEXT_NAMES.map((name) => [`body.${language}.${name}`, { label: `${TEXTS[name].label}, ${LANGUAGE_LABELS[language]}` }]),
      [`body.${language}.outcomes`, { label: `Outcomes, ${LANGUAGE_LABELS[language]}`, show: showRow, isLong: true }],
    ]),
  ),
} as unknown as Fields<Values>;

function valuesOf({ draft, permissionNote }: Pick<Detail, 'draft' | 'permissionNote'>): Values {
  const texts = LANGUAGES.flatMap((language) => [
    ...TEXT_NAMES.map((name) => [`body.${language}.${name}`, draft.body[language][name]] as const),
    [`body.${language}.outcomes`, toRows(draft.body[language].outcomes.map(({ text, source }) => ({ text, source })))] as const,
  ]);
  return {
    slug: draft.slug,
    clientName: draft.clientName ?? '',
    year: draft.year?.toString() ?? '',
    serviceSlugs: draft.serviceSlugs,
    heroImage: draft.heroImage ? packImage(draft.heroImage) : '',
    gallery: draft.gallery.map(packImage),
    permissionNote: permissionNote ?? '',
    ...Object.fromEntries(texts),
  } as Values;
}

const textOf = (values: Values, language: Language) => ({
  ...Object.fromEntries(TEXT_NAMES.map((name) => [name, values[`body.${language}.${name}`]])),
  outcomes: fromRows<WorkOutcome>(values[`body.${language}.outcomes`]),
});

const toBody = (values: Values) => ({
  slug: values.slug,
  clientName: values.clientName,
  // What is no number goes along as text, to be refused at its field.
  year: values.year.trim() === '' ? null : /^\d{4}$/.test(values.year.trim()) ? Number(values.year) : values.year,
  serviceSlugs: values.serviceSlugs,
  heroImage: values.heroImage ? readImage(values.heroImage) : null,
  gallery: values.gallery.map(readImage),
  body: { en: textOf(values, 'en'), id: textOf(values, 'id') },
  permissionNote: values.permissionNote,
});

const isSame = (a: Values, b: Values) =>
  (Object.keys(a) as (keyof Values)[]).every((name) =>
    name.endsWith('.outcomes') ? sameRows(a[name] as string[], b[name] as string[]) : JSON.stringify(a[name]) === JSON.stringify(b[name]),
  );

type Dialog = 'publish' | 'withdraw' | 'change' | null;

/** One page of the portfolio: write it in two languages, get the permission, publish it. */
export function PortfolioEditor({
  detail,
  webUrl,
  access,
}: {
  detail: Detail;
  webUrl: string;
  access: { edit: boolean; publish: boolean; withdraw: boolean };
}) {
  const { id, draft, published, permission, project, links, status } = detail;
  const isClientWork = draft.kind === 'client';
  const url = `/api/business/portfolio/${id}`;
  const notify = useNotice();
  const [refused, setRefused] = useState<{ message: string; issues: Record<string, string> } | null>(null);
  const [target, setTarget] = useState<LinkTarget | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const form = useRecordForm<Values, { revision: number }>({
    fields: FIELDS,
    values: valuesOf(detail),
    revision: detail.revision,
    url,
    toBody,
    latest: { url, read: (latest: Detail): Stored<Values> => ({ values: valuesOf(latest), revision: latest.revision }) },
    onSaved: async (_next, sent) => {
      // The server may have changed the note about the permission.
      const latest = await readBusiness<Detail>(url);
      if (!latest.ok) throw new Error('The saved page could not be read.');
      form.accept(valuesOf(latest.value), latest.value.revision, sent);
      setRefused(null);
      notify('Draft saved.');
    },
  });
  const { values, stored, set, accept, revision } = form;
  const isDirty = !isSame(values, stored);
  const latestValues = useRef(values);
  latestValues.current = values;
  // Publishing and answers change the revision too, and nothing is typed here that this could replace.
  useEffect(() => {
    if (detail.revision <= revision! || isDirty || form.busy) return;
    accept(valuesOf(detail), detail.revision, latestValues.current);
  }, [detail, revision, isDirty, form.busy, accept]);

  const issues = { ...refused?.issues, ...form.issues };
  const shown = { ...form, issues };
  // The list of messages above the form is for what stands at no field.
  const isAtField = (path: string) => path in FIELDS || /^(body\.(en|id)\.outcomes|heroImage|gallery)\b/.test(path);
  const others = Object.fromEntries(Object.entries(issues).filter(([path]) => !isAtField(path)));
  const wasSent = links[0]?.state === 'aktif' || permission !== null;
  const isUpToDate = published !== null && JSON.stringify({ ...published, clientName: null }) === JSON.stringify({ ...draft, clientName: null });
  const canPublish = permission !== null || Boolean(detail.permissionNote);
  const name = draft.body.id.title || draft.body.en.title || 'Untitled';
  const whenSaved = (action: () => void) => () => (isDirty ? notify('Save the changes first.') : action());
  const takeRefusal = ({ code, message, issues: missing }: { code: string; message: string; issues: Record<string, string> }) => {
    if (!['locale_incomplete', 'outcome_source_missing', 'image_missing', 'portfolio_incomplete'].includes(code)) return false;
    setTarget(null);
    setRefused({ message, issues: missing });
    return true;
  };

  return (
    <>
      <div className="cc-page-head cc-client-head">
        <div>
          <Link href="/portfolio" className="cc-text-link">
            All portfolio items
          </Link>
          <h1 className="cc-anywhere">{name}</h1>
          <div className="cc-list-meta">
            <span className={`cc-badge ${WORK_STATUS_BADGES[status]}`}>{WORK_STATUS_LABELS[status]}</span>
            <span>{WORK_KIND_LABELS[draft.kind]}</span>
            {project ? (
              <span className="cc-anywhere">
                {project.name}, {project.clientName}
              </span>
            ) : null}
          </div>
        </div>
        <div className="cc-actions">
          {published ? (
            <a className="cc-btn cc-btn--ghost" href={`${webUrl}/work/${published.slug}`} target="_blank" rel="noreferrer">
              View on site<span className="cc-sr"> (new tab)</span>
            </a>
          ) : null}
          {access.publish && isClientWork && !permission && !isUpToDate ? (
            <button
              type="button"
              className="cc-btn cc-btn--navy"
              aria-disabled={isDirty}
              onClick={whenSaved(() => setTarget({ portfolioId: id, revision: form.revision! }))}
            >
              Ask client for permission…
            </button>
          ) : null}
          {access.publish && canPublish && !isUpToDate ? (
            <button type="button" className="cc-btn cc-btn--lime" aria-disabled={isDirty} onClick={whenSaved(() => setDialog('publish'))}>
              Publish…
            </button>
          ) : null}
          {access.withdraw && published ? (
            <button type="button" className="cc-btn cc-btn--danger" onClick={() => setDialog('withdraw')}>
              Take off the site
            </button>
          ) : null}
        </div>
      </div>

      {refused ? (
        <p role="alert" className="cc-alert cc-alert--error">
          {refused.message} The parts to complete are marked.
        </p>
      ) : null}
      {published && !isUpToDate ? (
        <p className="cc-alert">
          This draft differs from what the site shows. The site keeps the version with permission until this one is published.
        </p>
      ) : null}
      {status === 'archived' ? (
        <p className="cc-alert">
          This portfolio item has been taken off the site{detail.withdrawnAt ? ` on ${formatMoment(detail.withdrawnAt)}` : ''}.
          {detail.withdrawReason ? ` Reason: ${detail.withdrawReason}.` : ''} Its images are removed from the site, so they must be uploaded again before publishing.
        </p>
      ) : null}
      {permission ? (
        <section className="cc-card cc-stack" aria-labelledby="work-permission">
          <h2 id="work-permission" className="cc-card-title">
            Client permission
          </h2>
          <dl className="cc-facts cc-facts--wide">
            <Fact term="Page content">Permission given</Fact>
            <Fact term="Client name">{permission.showClientName ? 'May be shown' : 'Kept private'}</Fact>
          </dl>
        </section>
      ) : null}
      <LinkPanel
        links={links}
        canManage={access.publish}
        canRenew={permission === null}
        onReissue={(linkId) => setTarget({ linkId })}
      />

      <div className="cc-card">
        <RecordFormView
          form={{ ...form, issues: others, submit: async () => (wasSent && isDirty ? setDialog('change') : form.submit()) }}
          label="Portfolio content"
          submitLabel="Save draft"
          closed={access.edit ? undefined : 'Your role can only read this portfolio item.'}
          note={
            <p className="cc-save-note" role="status">
              {isDirty ? 'There are unsaved changes' : 'All changes saved'}
            </p>
          }
        >
          <div className="cc-form-pair cc-form-pair--roomy">
            {isClientWork ? (
              <TextField form={shown} name="clientName" optional inputProps={{ maxLength: 120 }} hint="The client decides whether this name is shown." />
            ) : null}
            <TextField form={shown} name="year" optional inputProps={{ inputMode: 'numeric', maxLength: 4 }} />
          </div>
          <ChoiceField form={shown} name="serviceSlugs" options={optionsOf(UNIT_LABELS)} />
          <TextField
            form={shown}
            name="slug"
            inputProps={{ maxLength: 80, readOnly: detail.isSlugLocked, autoCapitalize: 'none', spellCheck: false }}
            hint={
              detail.isSlugLocked
                ? 'An address that has been published cannot be changed.'
                : `${webUrl.replace(/^https?:\/\//, '')}/work/${values.slug}. Leave the client name out if it may be kept private.`
            }
          />

          <section className="cc-stack cc-stack--tight" aria-labelledby="work-images">
            <h2 id="work-images" className="cc-card-title">
              Images
            </h2>
            {values.heroImage ? (
              <ImageField
                name="Main image"
                path="heroImage"
                value={values.heroImage}
                issues={issues}
                onChange={(image) => set('heroImage', image)}
                onRemove={() => set('heroImage', '')}
              />
            ) : (
              <>
                {issues.heroImage ? <p className="cc-ss-error">{issues.heroImage}</p> : null}
                <ImageUpload label="Main image" onAdd={(image) => set('heroImage', packImage(image))} />
              </>
            )}
            {values.gallery.map((image, index) => (
              <ImageField
                key={`${index}-${readImage(image).fileId}`}
                name={`Image ${index + 1}`}
                path={`gallery.${index}`}
                value={image}
                issues={issues}
                onChange={(next) => set('gallery', values.gallery.map((other, at) => (at === index ? next : other)))}
                onRemove={() => set('gallery', values.gallery.filter((_, at) => at !== index))}
              />
            ))}
            {values.gallery.length < 12 ? (
              <ImageUpload
                key={values.gallery.length}
                label="Add image to gallery"
                onAdd={(image) => set('gallery', [...latestValues.current.gallery, packImage(image)])}
              />
            ) : null}
          </section>

          {TEXT_NAMES.map((text) => (
            <div key={text} className="cc-form-pair cc-form-pair--roomy">
              {LANGUAGES.map((language) =>
                TEXTS[text].rows === 1 ? (
                  <TextField key={language} form={shown} name={`body.${language}.${text}`} inputProps={{ maxLength: 120, lang: language }} />
                ) : (
                  <TextAreaField key={language} form={shown} name={`body.${language}.${text}`} rows={TEXTS[text].rows} />
                ),
              )}
            </div>
          ))}
          <div className="cc-form-pair cc-form-pair--roomy">
            {LANGUAGES.map((language) => (
              <section key={language} className="cc-stack cc-stack--tight" aria-labelledby={`work-outcomes-${language}`}>
                <h2 id={`work-outcomes-${language}`} className="cc-card-title">
                  Outcomes, {LANGUAGE_LABELS[language]}
                </h2>
                <ListRows
                  name={`body.${language}.outcomes`}
                  rowName="Outcome"
                  addLabel="Add outcome"
                  columns={[
                    { name: 'text', label: 'Outcome', max: 300, isWide: true },
                    { name: 'source', label: 'Source', max: 200 },
                  ]}
                  value={values[`body.${language}.outcomes`]}
                  issues={issues}
                  max={12}
                  onChange={(rows) => set(`body.${language}.outcomes`, rows)}
                />
              </section>
            ))}
          </div>
          <p className="cc-ss-muted">Leave this empty when there is no outcome that can be shown to be true. Every outcome needs a source.</p>

          <TextAreaField
            form={shown}
            name="permissionNote"
            optional={isClientWork}
            hint={
              isClientWork
                ? 'Only when permission did not come through the link: name the proof and its date. This note is cleared when the content changes.'
                : 'Why this may be shown, for example "Owned by colonyhub".'
            }
          />
        </RecordFormView>
      </div>

      <ReviewLinkDialog
        target={target}
        subject="portfolio"
        title={target && 'linkId' in target ? 'Create new link' : 'Ask client for permission'}
        submitLabel="Create link"
        webUrl={webUrl}
        locale={detail.locale}
        whatsappDigits={null}
        onClose={() => setTarget(null)}
        onDone={() => setRefused(null)}
        onRefused={takeRefusal}
      >
        <p>
          The client sees this draft in both languages, then gives permission, asks for changes or declines. The client also decides whether their name is shown. The link is valid for 30 days.
        </p>
      </ReviewLinkDialog>
      <ConfirmDialog
        open={dialog === 'change'}
        title="Save changes"
        submitLabel="Save and ask for permission again later"
        onClose={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          void form.submit();
        }}
      >
        <p>Client permission only covers the content the client has seen. After saving, the link is closed and permission must be asked again.</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={dialog === 'publish'}
        title="Publish to site"
        submitLabel="Publish"
        mutation={{ method: 'POST', url: `${url}/publish`, body: { expectedRevision: form.revision! } }}
        onClose={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          setRefused(null);
          notify('Published. The site shows it within a few minutes.');
        }}
      >
        <p>
          Anyone can read this page at colonyhub.id/work/{draft.slug}, and its address can no longer be changed.
          {permission?.showClientName === false ? ' The client name is not shown.' : ''}
        </p>
      </ConfirmDialog>
      <WithdrawDialog
        open={dialog === 'withdraw'}
        url={`${url}/withdraw`}
        onClose={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          notify('Taken off the site.');
        }}
      >
        The page and its images are removed from the site. To publish it again, the images must be uploaded again
        {isClientWork ? ' and client permission must be asked again' : ''}.
      </WithdrawDialog>
      <LeaveGuard when={isDirty} />
    </>
  );
}
