'use client';

import { RecordFormView, TextField, useRecordForm, type Fields } from '../shared';
import { itemForm, itemUrl } from './items';
import { ItemSection } from './ItemSection';
import type { ProjectAccess, ProjectLinkView, ProjectView } from './types';

/** Where the files and the tools of a project are. */
export function LinkList({ detail: { project, links }, access }: { detail: ProjectView; access: ProjectAccess }) {
  return (
    <ItemSection
      id="project-links"
      title="Tautan"
      noun="tautan"
      items={links.items}
      limitReached={links.limitReached}
      empty="Belum ada tautan."
      canAdd={access.create}
      intro={<p className="cc-ss-muted">Untuk tim saja. Jangan simpan kata sandi di sini.</p>}
      removeUrl={(item) => `${itemUrl(project.id, 'links', item.id)}/remove`}
      nameOf={({ label }) => label}
      form={(props) => <LinkForm projectId={project.id} {...props} />}
    >
      {(item, { edit, remove }) => (
        <>
          <div className="cc-list-main">
            <p className="cc-list-title">{item.label}</p>
            <a href={item.url} target="_blank" rel="noreferrer" className="cc-text-link">
              {item.url}
              <span className="cc-sr"> (tab baru)</span>
            </a>
          </div>
          <div className="cc-actions">
            {access.edit ? (
              <button type="button" className="cc-btn cc-btn--ghost" onClick={() => edit(item)}>
                Ubah<span className="cc-sr"> {item.label}</span>
              </button>
            ) : null}
            {access.delete ? (
              <button type="button" className="cc-btn cc-btn--ghost" onClick={() => remove(item)}>
                Hapus<span className="cc-sr"> {item.label}</span>
              </button>
            ) : null}
          </div>
        </>
      )}
    </ItemSection>
  );
}

type Values = { label: string; url: string };

const FIELDS: Fields<Values> = { label: { label: 'Nama tautan' }, url: { label: 'Alamat' } };
const valuesOf = ({ label, url }: ProjectLinkView): Values => ({ label, url });

function LinkForm({
  projectId,
  item,
  onSaved,
  onCancel,
}: {
  projectId: string;
  item: ProjectLinkView | undefined;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const form = useRecordForm<Values, unknown>({
    fields: FIELDS,
    values: item ? valuesOf(item) : { label: '', url: '' },
    ...itemForm(projectId, 'links', item, valuesOf),
    toBody: (values) => values,
    onSaved,
  });
  return (
    <RecordFormView form={form} label={item ? 'Ubah tautan' : 'Tambah tautan'} submitLabel="Simpan tautan" onCancel={onCancel}>
      <TextField form={form} name="label" autoFocus inputProps={{ maxLength: 100, placeholder: 'Contoh: Folder desain' }} />
      <TextField form={form} name="url" type="url" hint="Diawali https://." inputProps={{ maxLength: 2000 }} />
    </RecordFormView>
  );
}
