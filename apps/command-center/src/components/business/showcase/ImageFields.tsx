'use client';

import { useState } from 'react';
import type { WorkImage, WorkImageInput } from '@colonyhub/content/business';
import type { UploadedFile } from '@/lib/upload-limits';
import { FileUpload } from '../FileUpload';
import { RowField } from '../shared';

/** How the form holds an image: one text, with its keys always in this order. */
export const packImage = ({ fileId, width, height, alt }: WorkImageInput | WorkImage): string =>
  JSON.stringify({ fileId, width, height, alt: { en: alt.en, id: alt.id } });
export const readImage = (text: string) => JSON.parse(text) as WorkImageInput;

/** The size decides how much room the page keeps before the image is there. */
function sizeOf(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error('The image could not be read.'));
    image.src = url;
  });
}

const addressOf = (fileId: string) => `/api/business/files/${fileId}`;

export function ImageField({
  name,
  path,
  value,
  issues,
  onChange,
  onRemove,
}: {
  name: string;
  /** In a message of the server: `heroImage` or `gallery.0`. */
  path: string;
  value: string;
  issues: Record<string, string>;
  onChange: (value: string) => void;
  onRemove: () => void;
}) {
  const image = readImage(value);
  return (
    <fieldset className="cc-row-card">
      <legend>{name}</legend>
      {image.fileId ? (
        // eslint-disable-next-line @next/next/no-img-element -- a private address that only this session may read
        <img className="cc-work-image" src={addressOf(image.fileId)} width={image.width} height={image.height} alt={image.alt.id} />
      ) : (
        <p className="cc-alert">Gambar ini sudah dihapus dari situs. Unggah lagi untuk memakainya.</p>
      )}
      {issues[path] ? <p className="cc-ss-error">{issues[path]}</p> : null}
      {image.fileId ? null : (
        <ImageUpload label="Unggah ulang" onAdd={(added) => onChange(packImage({ ...added, alt: image.alt }))} />
      )}
      <div className="cc-form-pair cc-form-pair--roomy">
        {(['en', 'id'] as const).map((language) => (
          <RowField
            key={language}
            label={language === 'en' ? 'Teks alternatif, Inggris' : 'Teks alternatif, Indonesia'}
            path={`${path}.alt.${language}`}
            error={issues[`${path}.alt.${language}`]}
          >
            {(control) => (
              <input
                {...control}
                className="cc-input"
                autoComplete="off"
                maxLength={200}
                value={image.alt[language]}
                onChange={(event) => onChange(packImage({ ...image, alt: { ...image.alt, [language]: event.target.value } }))}
              />
            )}
          </RowField>
        ))}
      </div>
      <button type="button" className="cc-btn cc-btn--ghost" onClick={onRemove}>
        Hapus<span className="cc-sr"> {name}</span>
      </button>
    </fieldset>
  );
}

export function ImageUpload({ label, onAdd }: { label: string; onAdd: (image: WorkImageInput) => void }) {
  const [hasFailed, setHasFailed] = useState(false);
  const add = async ({ id }: UploadedFile) => {
    try {
      const size = await sizeOf(addressOf(id));
      setHasFailed(false);
      onAdd({ fileId: id, ...size, alt: { en: '', id: '' } });
    } catch {
      setHasFailed(true);
    }
  };
  return (
    <>
      <FileUpload purpose="portofolio" label={label} onUploaded={(file) => void add(file)} />
      {hasFailed ? (
        <p role="alert" className="cc-ss-error">
          Gambar ini tidak bisa dibuka lagi setelah diunggah. Coba gambar lain.
        </p>
      ) : null}
    </>
  );
}
