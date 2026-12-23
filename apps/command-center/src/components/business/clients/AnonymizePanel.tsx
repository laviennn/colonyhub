import { ErasePanel } from '../shared';

const REMOVED = [
  'nama, semua kontak, data tagihan, dan catatan klien',
  'isi prospek dan semua aktivitasnya',
  'layanan dan pemegang akses',
  'nama perpanjangan, dan pengingatnya berhenti',
  'konten di kalender dan brief kampanye',
];

export function AnonymizePanel({
  client,
  onlyInactive,
  onClose,
  onDone,
}: {
  /** Null keeps it closed. */
  client: { id: string; name: string } | null;
  /** From the list of inactive prospects: the months, so the server refuses anyone who is active again. */
  onlyInactive?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  return (
    <ErasePanel
      open={client !== null}
      name={client?.name ?? ''}
      url={`/api/business/clients/${client?.id}/anonymize`}
      body={{ inactive: onlyInactive }}
      removed={REMOVED}
      kept="Sumber, tahap, dan tanggal prospek tetap tersimpan tanpa nama, untuk statistik."
      onClose={onClose}
      onDone={onDone}
    />
  );
}
