'use client';

import { useId, useRef, useState } from 'react';
import { resizeImage, UnreadableImageError } from '@/lib/resize-image';
import {
  IMAGE_TYPES,
  MAX_UPLOAD_BYTES,
  UPLOAD_TYPES,
  type UploadedFile,
  type UploadPurpose,
} from '@/lib/upload-limits';

/** One chosen file. A retry sends the same id, so the server never stores it twice. */
type Attempt = { file: File; operationId: string };
type State =
  | { step: 'idle' }
  | { step: 'busy'; message: string }
  | { step: 'error'; message: string; retry?: Attempt };

const TIMEOUT_MS = 90_000;

const formatSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toLocaleString('id-ID', { maximumFractionDigits: 1 })} MB`;

/**
 * Uploads one file and hands the result to the form around it, which sends the id along when it saves.
 * Until then the file has no owner and is removed after 24 hours.
 */
export function FileUpload({
  purpose,
  label,
  onUploaded,
}: {
  purpose: UploadPurpose;
  label: string;
  onUploaded?: (file: UploadedFile) => void;
}) {
  const labelId = useId();
  const hintId = useId();
  const input = useRef<HTMLInputElement>(null);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState<State>({ step: 'idle' });
  const [saved, setSaved] = useState<UploadedFile | null>(null);
  const isBusy = state.step === 'busy';

  const isImageOnly = purpose === 'portofolio';
  const types = isImageOnly ? IMAGE_TYPES : UPLOAD_TYPES;
  const typeNames = isImageOnly ? 'JPG, PNG, atau WebP' : 'JPG, PNG, WebP, atau PDF';
  const wrongType = `Berkas ini tidak bisa dipakai. Pilih ${typeNames}.`;

  const send = async (attempt: Attempt) => {
    setState({ step: 'busy', message: 'Mengunggah berkas…' });
    let response: Response;
    try {
      response = await fetch(`/api/business/files/upload/${purpose}`, {
        method: 'POST',
        headers: {
          'Content-Type': attempt.file.type,
          'X-File-Name': encodeURIComponent(attempt.file.name),
          'X-Operation-Id': attempt.operationId,
        },
        body: attempt.file,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      const message = `Koneksi terputus. ${attempt.file.name} belum tersimpan.`;
      return setState({ step: 'error', message, retry: attempt });
    }
    const answer = await response.json().catch(() => null);
    if (!response.ok || !answer?.ok) {
      const canRetry = response.ok || response.status >= 500 || response.status === 429;
      return setState({
        step: 'error',
        message:
          (answer?.error ?? 'Berkas belum tersimpan. Coba lagi.') +
          (answer?.correlationId ? ` Kode: ${answer.correlationId}` : ''),
        retry: canRetry ? attempt : undefined,
      });
    }
    setSaved(answer.value);
    setState({ step: 'idle' });
    // Last and outside any catch: the file is saved, so an error in the form is the form's own.
    onUploaded?.(answer.value);
  };

  const choose = async (chosen: File) => {
    if (!types.includes(chosen.type)) return setState({ step: 'error', message: wrongType });
    let file = chosen;
    if (IMAGE_TYPES.includes(chosen.type)) {
      setState({ step: 'busy', message: 'Menyiapkan gambar…' });
      try {
        file = await resizeImage(chosen);
      } catch (error) {
        const message = error instanceof UnreadableImageError ? wrongType : 'Gambar ini gagal disiapkan. Coba gambar lain.';
        return setState({ step: 'error', message });
      }
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      const message = `Berkas ini ${formatSize(file.size)}. Ukuran paling besar 4 MB.`;
      return setState({ step: 'error', message });
    }
    await send({ file, operationId: crypto.randomUUID() });
  };

  return (
    <div className="cc-upload" role="group" aria-labelledby={labelId}>
      <p id={labelId} className="cc-upload-label">
        {label}
      </p>
      <p id={hintId} className="cc-ss-muted">
        {isImageOnly ? `${typeNames}.` : `${typeNames}, paling besar 4 MB.`} Foto dikecilkan otomatis sebelum dikirim.
      </p>
      <input
        ref={input}
        type="file"
        accept={types.join(',')}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Otherwise choosing the same file again would not count as a change.
          event.target.value = '';
          if (file) void choose(file);
        }}
      />
      {saved ? (
        <p className="cc-upload-file">
          <span className="cc-upload-name">{saved.originalName}</span>
          <span className="cc-ss-muted">{formatSize(saved.byteSize)}</span>
          <a href={saved.url ?? `/api/business/files/${saved.id}`} target="_blank" rel="noreferrer">
            Lihat berkas<span className="cc-upload-hidden"> {saved.originalName} (tab baru)</span>
          </a>
        </p>
      ) : null}
      {state.step === 'error' ? (
        <p role="alert" className="cc-alert cc-alert--error">
          {state.message}
        </p>
      ) : null}
      <div className="cc-upload-actions">
        {/* aria-disabled keeps the focus here while the file is on its way. */}
        <button
          ref={chooseButton}
          type="button"
          className="cc-btn cc-btn--ghost"
          aria-describedby={hintId}
          aria-disabled={isBusy}
          onClick={() => {
            if (!isBusy) input.current?.click();
          }}
        >
          {saved ? 'Ganti berkas' : 'Pilih berkas'}
        </button>
        {state.step === 'error' && state.retry ? (
          <button
            type="button"
            className="cc-btn cc-btn--navy"
            onClick={() => {
              chooseButton.current?.focus();
              void send(state.retry!);
            }}
          >
            Coba lagi
          </button>
        ) : null}
        <span role="status" className="cc-ss-muted">
          {isBusy ? state.message : saved && state.step === 'idle' ? 'Berkas tersimpan.' : ''}
        </span>
      </div>
    </div>
  );
}
