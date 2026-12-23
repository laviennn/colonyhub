'use client';

import { useState } from 'react';
import type { Assignee } from '@colonyhub/db';
import { ClientPicker, type PickedClient } from '../proposals/ClientPicker';
import {
  ChoiceField,
  formatDate,
  labelOf,
  optionsOf,
  RecordFormView,
  SelectField,
  TextAreaField,
  TextField,
  useReading,
  useRecordForm,
  type ListData,
} from '../shared';
import { CHANNEL_LABELS, CONTENT_STATUS_LABELS, FORMAT_LABELS } from './labels';
import type { ContentItem } from './types';

const API = '/api/business/content-items';

type Values = {
  clientId: string;
  projectId: string;
  channel: string;
  format: string;
  title: string;
  status: string;
  plannedOn: string;
  plannedTime: string;
  assigneeId: string;
  assetUrl: string;
  caption: string;
  brief: string;
  publishedUrl: string;
};

const valuesOf = (item: ContentItem): Values => ({
  clientId: item.clientId,
  projectId: item.projectId ?? '',
  channel: item.channel,
  format: item.format,
  title: item.title,
  status: item.status,
  plannedOn: item.plannedOn ?? '',
  plannedTime: item.plannedTime ?? '',
  assigneeId: item.assigneeId ?? '',
  assetUrl: item.assetUrl ?? '',
  caption: item.caption ?? '',
  brief: item.brief ?? '',
  publishedUrl: item.publishedUrl ?? '',
});

/** The stored choice stays in the list, also while the list is loading or no longer has it. */
function withStored(options: { id: string; name: string }[], id: string | null | undefined, name: string | null | undefined) {
  const entries = options.map((option) => [option.id, option.name] as const);
  return id && name && !options.some((option) => option.id === id) ? [[id, name] as const, ...entries] : entries;
}

/** With `item` it changes that one, without it adds one, for `client` unless another is picked. */
export function ContentItemForm({
  item,
  client: preset = null,
  onSaved,
  onCancel,
}: {
  item?: ContentItem;
  client?: PickedClient | null;
  onSaved: (item: ContentItem) => void;
  onCancel: () => void;
}) {
  const [client, setClient] = useState<PickedClient | null>(item ? { id: item.clientId, name: item.clientName } : preset);
  const assignees = useReading<ListData<Assignee>>(`${API}/assignees`);
  const projects = useReading<ListData<{ id: string; name: string }>>(client ? `${API}/projects` : null, { clientId: client?.id ?? '' });
  const projectOptions = withStored(projects.data?.items ?? [], item?.projectId, item?.projectName);
  const assigneeOptions = withStored(
    (assignees.data?.items ?? []).filter(({ status }) => status === 'aktif'),
    item?.assigneeId,
    item?.assigneeName,
  );

  const form = useRecordForm<Values, ContentItem>({
    fields: {
      clientId: { label: 'Client' },
      projectId: { label: 'Project', show: labelOf(Object.fromEntries(projectOptions)) },
      channel: { label: 'Channel', show: labelOf(CHANNEL_LABELS) },
      format: { label: 'Format', show: labelOf(FORMAT_LABELS) },
      title: { label: 'Title' },
      status: { label: 'Status', show: labelOf(CONTENT_STATUS_LABELS) },
      plannedOn: { label: 'Publish date', show: formatDate },
      plannedTime: { label: 'Publish time (WIB)' },
      assigneeId: { label: 'Owner', show: labelOf(Object.fromEntries(assigneeOptions)) },
      assetUrl: { label: 'Asset link' },
      caption: { label: 'Caption' },
      brief: { label: 'Brief for the team' },
      publishedUrl: { label: 'Link to the published content' },
    },
    values: item
      ? valuesOf(item)
      : {
          clientId: preset?.id ?? '',
          projectId: '',
          channel: 'instagram',
          format: 'feed',
          title: '',
          status: 'dikerjakan',
          plannedOn: '',
          plannedTime: '',
          assigneeId: '',
          assetUrl: '',
          caption: '',
          brief: '',
          publishedUrl: '',
        },
    revision: item?.revision,
    url: item ? `${API}/${item.id}` : API,
    // The status of stored content has buttons of its own.
    toBody: ({ status, publishedUrl, ...values }) => (item ? { ...values, publishedUrl } : { ...values, status }),
    latest: {
      url: `${API}/${item?.id}`,
      read: (latest: ContentItem) => ({ values: valuesOf(latest), revision: latest.revision }),
    },
    onSaved,
  });

  return (
    <RecordFormView
      form={form}
      label={item ? 'Edit content' : 'Add content'}
      submitLabel="Save content"
      onCancel={onCancel}
    >
      {item?.status === 'menunggu_klien' ? (
        <p className="cc-alert">
          This content is waiting for an answer from the client. If the title, caption, asset link or date changes, the client can no longer answer the old version and this content <strong>must be sent to the client again</strong>.
        </p>
      ) : null}
      {item && ['disetujui', 'dijadwalkan'].includes(item.status) ? (
        <p className="cc-alert">
          The client is not told about changes made here. If it needs approval again, move it to In progress and send it again.
        </p>
      ) : null}
      {item ? null : (
        <ClientPicker
          url={`${API}/clients`}
          value={client}
          error={form.issues.clientId && 'Choose the client.'}
          onChange={(picked) => {
            setClient(picked);
            form.set('clientId', picked?.id ?? '');
            form.set('projectId', '');
          }}
        />
      )}
      <TextField form={form} name="title" autoFocus={Boolean(client)} inputProps={{ maxLength: 200 }} />
      <div className="cc-form-pair">
        <SelectField form={form} name="channel" options={optionsOf(CHANNEL_LABELS)} />
        <SelectField form={form} name="format" options={optionsOf(FORMAT_LABELS)} />
      </div>
      {item ? null : (
        <ChoiceField
          form={form}
          name="status"
          options={[
            ['ide', CONTENT_STATUS_LABELS.ide],
            ['dikerjakan', CONTENT_STATUS_LABELS.dikerjakan],
          ]}
        />
      )}
      <div className="cc-form-pair">
        <TextField form={form} name="plannedOn" type="date" optional />
        <TextField form={form} name="plannedTime" type="time" optional />
      </div>
      <TextAreaField form={form} name="caption" optional rows={5} hint="The client reads this caption when approving." />
      <TextField
        form={form}
        name="assetUrl"
        type="url"
        optional
        hint="An image or video that the client can open, for example in Google Drive."
        inputProps={{ maxLength: 2048, placeholder: 'https://' }}
      />
      {item?.status === 'tayang' || item?.publishedUrl ? (
        <TextField form={form} name="publishedUrl" type="url" optional={item.status !== 'tayang'} inputProps={{ maxLength: 2048 }} />
      ) : null}
      <SelectField form={form} name="projectId" optional empty="No project" options={projectOptions} />
      <SelectField form={form} name="assigneeId" optional empty="None yet" options={assigneeOptions} />
      <TextAreaField form={form} name="brief" optional rows={4} hint="Only for the team. The client does not see it." />
    </RecordFormView>
  );
}
