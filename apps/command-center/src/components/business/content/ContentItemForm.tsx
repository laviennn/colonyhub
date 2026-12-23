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
      clientId: { label: 'Klien' },
      projectId: { label: 'Proyek', show: labelOf(Object.fromEntries(projectOptions)) },
      channel: { label: 'Kanal', show: labelOf(CHANNEL_LABELS) },
      format: { label: 'Format', show: labelOf(FORMAT_LABELS) },
      title: { label: 'Judul' },
      status: { label: 'Status', show: labelOf(CONTENT_STATUS_LABELS) },
      plannedOn: { label: 'Tanggal tayang', show: formatDate },
      plannedTime: { label: 'Jam tayang (WIB)' },
      assigneeId: { label: 'Penanggung jawab', show: labelOf(Object.fromEntries(assigneeOptions)) },
      assetUrl: { label: 'Tautan aset' },
      caption: { label: 'Caption' },
      brief: { label: 'Brief untuk tim' },
      publishedUrl: { label: 'Tautan konten yang tayang' },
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
      label={item ? 'Ubah konten' : 'Tambah konten'}
      submitLabel="Simpan konten"
      onCancel={onCancel}
    >
      {item?.status === 'menunggu_klien' ? (
        <p className="cc-alert">
          Konten ini sedang menunggu jawaban klien. Jika judul, caption, tautan aset, atau tanggalnya berubah, klien tidak
          bisa menjawab versi lama lagi dan konten ini <strong>harus dikirim lagi ke klien</strong>.
        </p>
      ) : null}
      {item && ['disetujui', 'dijadwalkan'].includes(item.status) ? (
        <p className="cc-alert">
          Klien tidak diberi tahu tentang perubahan di sini. Jika perlu disetujui lagi, pindahkan ke Dikerjakan, lalu kirim
          lagi.
        </p>
      ) : null}
      {item ? null : (
        <ClientPicker
          url={`${API}/clients`}
          value={client}
          error={form.issues.clientId && 'Pilih kliennya.'}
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
      <TextAreaField form={form} name="caption" optional rows={5} hint="Klien membaca caption ini saat menyetujui." />
      <TextField
        form={form}
        name="assetUrl"
        type="url"
        optional
        hint="Gambar atau video yang bisa dibuka klien, misalnya di Google Drive."
        inputProps={{ maxLength: 2048, placeholder: 'https://' }}
      />
      {item?.status === 'tayang' || item?.publishedUrl ? (
        <TextField form={form} name="publishedUrl" type="url" optional={item.status !== 'tayang'} inputProps={{ maxLength: 2048 }} />
      ) : null}
      <SelectField form={form} name="projectId" optional empty="Tanpa proyek" options={projectOptions} />
      <SelectField form={form} name="assigneeId" optional empty="Belum ada" options={assigneeOptions} />
      <TextAreaField form={form} name="brief" optional rows={4} hint="Hanya untuk tim. Klien tidak melihatnya." />
    </RecordFormView>
  );
}
