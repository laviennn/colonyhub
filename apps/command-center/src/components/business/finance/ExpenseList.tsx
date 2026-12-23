'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { formatRupiah } from '@colonyhub/content/business';
import {
  EmptyState,
  Fact,
  FilterSelect,
  formatDate,
  formatPeriod,
  LimitNote,
  LoadingState,
  RefusalAlert,
  SidePanel,
  useNotice,
  useReading,
  useSteps,
  type ListData,
} from '../shared';
import { ExpenseForm, type ExpenseMode } from './ExpenseForm';
import { FUND_LABELS } from './labels';
import { listHref, type FinanceParams } from './params';
import { ActionDialog } from './parts';
import type { Category, ExpenseItem, FinanceAccess, Member, SavedExpense } from './types';

const ROWS_PER_STEP = 25;
type Opened = { mode: 'new' } | { mode: Exclude<ExpenseMode, 'new'> | 'void' | 'successor'; expense: ExpenseItem };

export function ExpenseList({
  list: { items, limitReached },
  params,
  categories,
  members,
  access,
}: {
  list: ListData<ExpenseItem>;
  params: FinanceParams;
  categories: Category[];
  members: Member[];
  access: FinanceAccess;
}) {
  const router = useRouter();
  const notify = useNotice();
  const [opened, setOpened] = useState<Opened | null>(null);
  const { visible, more } = useSteps(items, ROWS_PER_STEP);
  const { kategori, dana, klien, proyek, waktu, bulan } = params;
  const status = params.status === 'batal' ? 'batal' : undefined;
  const filters = { kategori, dana, klien, proyek, waktu, status } as const;
  const go = (change: Partial<FinanceParams>) =>
    router.push(listHref(params, 'pengeluaran', { ...filters, ...change }), { scroll: false });

  const close = () => setOpened(null);
  const picked = opened && opened.mode !== 'new' ? opened.expense : undefined;
  // As the list has it now: a colleague may have changed it since it was opened.
  const expense = picked && (items.find(({ id }) => id === picked.id) ?? picked);
  const form = opened?.mode === 'new' || opened?.mode === 'edit' || opened?.mode === 'replace' ? opened.mode : null;
  const onSaved = (saved: SavedExpense) => {
    close();
    notify(
      saved.warning === 'talangan'
        ? 'Pengeluaran tersimpan. Saldo titipan klien ini kurang, jadi selisihnya ditalangi colonyhub.'
        : 'Pengeluaran tersimpan.',
    );
  };
  return (
    <>
      <div className="cc-toolbar">
        <div className="cc-fin-filters">
          <FilterSelect
            label="Waktu"
            all={formatPeriod(bulan)}
            options={{ semua: 'Semua bulan' }}
            value={waktu ?? ''}
            onChange={(value) => go({ waktu: value === 'semua' ? 'semua' : undefined })}
          />
          <FilterSelect
            label="Kategori"
            all="Semua kategori"
            options={Object.fromEntries(categories.map(({ key, label }) => [key, label]))}
            value={kategori ?? ''}
            onChange={(value) => go({ kategori: value || undefined })}
          />
          <FilterSelect
            label="Dana"
            all="Semua dana"
            options={FUND_LABELS}
            value={dana ?? ''}
            onChange={(value) => go({ dana: (value || undefined) as FinanceParams['dana'] })}
          />
          <FilterSelect
            label="Status"
            all="Tercatat"
            options={{ batal: 'Batal' }}
            value={status ?? ''}
            onChange={(value) => go({ status: value === 'batal' ? 'batal' : undefined })}
          />
        </div>
        {access.create ? (
          <button type="button" className="cc-btn cc-btn--navy" onClick={() => setOpened({ mode: 'new' })}>
            + Catat pengeluaran
          </button>
        ) : null}
      </div>
      {klien || proyek ? (
        <p className="cc-fin-origin">
          Hanya {proyek ? `proyek ${items[0]?.projectName ?? 'ini'}` : `klien ${items[0]?.clientName ?? 'ini'}`}.{' '}
          <Link href={listHref(params, 'pengeluaran')} className="cc-text-link">
            Tampilkan semua pengeluaran
          </Link>
        </p>
      ) : null}
      {items.length === 0 ? (
        <EmptyState>
          {status ? 'Tidak ada pengeluaran yang dibatalkan' : 'Belum ada pengeluaran'}
          {waktu ? '' : ` di ${formatPeriod(bulan)}`} dengan pilihan ini.
        </EmptyState>
      ) : (
        <ul className="cc-list">
          {visible.map((item) => {
            const { id, amount, description } = item;
            const isValid = item.status === 'sah';
            const forReader = (
              <span className="cc-sr">
                {' '}
                {description}, {formatRupiah(amount)}
              </span>
            );
            return (
              <li key={id} className="cc-list-row cc-client-row">
                <div className="cc-list-main">
                  <p className="cc-list-title">{description}</p>
                  <p className="cc-list-meta">
                    {isValid ? null : <span className="cc-badge cc-badge--archived">Dibatalkan</span>}
                    <span>{formatDate(item.spentOn)}</span>
                    <span>{item.categoryLabel}</span>
                    {item.fund === 'titipan' ? <span>{FUND_LABELS.titipan}</span> : null}
                    {[item.clientName, item.projectName, item.teamMemberName, item.vendor].map((name, index) =>
                      name ? (
                        <span key={index} className="cc-anywhere">
                          {name}
                        </span>
                      ) : null,
                    )}
                    {item.proofFileId ? (
                      <a href={`/api/business/files/${item.proofFileId}`} target="_blank" rel="noreferrer" className="cc-text-link">
                        Lihat bukti<span className="cc-sr"> (tab baru)</span>
                      </a>
                    ) : null}
                    {item.proofUrl ? (
                      <a href={item.proofUrl} target="_blank" rel="noreferrer" className="cc-text-link">
                        Buka tautan bukti<span className="cc-sr"> (tab baru)</span>
                      </a>
                    ) : null}
                  </p>
                  {item.voidReason ? <p className="cc-ss-muted">Alasan: {item.voidReason}</p> : null}
                </div>
                <p className="cc-proposal-sum">
                  <span>{formatRupiah(amount)}</span>
                </p>
                <div className="cc-actions">
                  {item.replacedById ? (
                    <button
                      type="button"
                      className="cc-btn cc-btn--ghost"
                      onClick={() => setOpened({ mode: 'successor', expense: item })}
                    >
                      Lihat penggantinya{forReader}
                    </button>
                  ) : null}
                  {isValid && access.edit ? (
                    <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setOpened({ mode: 'edit', expense: item })}>
                      Ubah{forReader}
                    </button>
                  ) : null}
                  {isValid && access.delete && access.create ? (
                    <button
                      type="button"
                      className="cc-btn cc-btn--ghost"
                      onClick={() => setOpened({ mode: 'replace', expense: item })}
                    >
                      Perbaiki{forReader}
                    </button>
                  ) : null}
                  {isValid && access.delete ? (
                    <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setOpened({ mode: 'void', expense: item })}>
                      Batalkan{forReader}
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {more}
      <LimitNote reached={limitReached} count={items.length} />

      <SidePanel
        open={form !== null}
        onClose={close}
        title={form === 'edit' ? 'Ubah pengeluaran' : form === 'replace' ? 'Perbaiki pengeluaran' : 'Catat pengeluaran'}
      >
        {form ? (
          <ExpenseForm
            key={expense?.id}
            mode={form}
            expense={expense}
            categories={categories}
            members={members}
            onSaved={onSaved}
            onCancel={close}
          />
        ) : null}
      </SidePanel>
      <ActionDialog
        open={opened?.mode === 'void'}
        title="Batalkan pengeluaran"
        submitLabel="Batalkan pengeluaran"
        fields={{ reason: { label: 'Alasan' } }}
        values={{ reason: '' }}
        mutation={({ reason }) => ({
          method: 'POST',
          url: `/api/business/expenses/${expense?.id}/void`,
          body: { expectedRevision: expense?.revision, reason },
        })}
        onClose={close}
        onDone={() => {
          close();
          notify('Pengeluaran dibatalkan.');
        }}
      >
        <p>Pengeluaran ini keluar dari semua laporan. Catatannya tetap terlihat di filter Batal.</p>
      </ActionDialog>
      <SidePanel open={opened?.mode === 'successor'} onClose={close} title="Catatan pengganti" variant="dialog">
        {expense?.replacedById ? <Successor id={expense.replacedById} categories={categories} /> : null}
      </SidePanel>
    </>
  );
}

function Successor({ id, categories }: { id: string; categories: Category[] }) {
  const { data, error, reload } = useReading<SavedExpense>(`/api/business/expenses/${id}`);
  if (error) return <RefusalAlert refusal={error} onRetry={reload} />;
  if (!data) return <LoadingState />;
  return (
    <dl className="cc-facts">
      <Fact term="Nominal">{formatRupiah(data.amount)}</Fact>
      <Fact term="Tanggal">{formatDate(data.spentOn)}</Fact>
      <Fact term="Keterangan">{data.description}</Fact>
      <Fact term="Kategori">{categories.find(({ key }) => key === data.categoryKey)?.label ?? data.categoryKey}</Fact>
      <Fact term="Dibayar dari">{FUND_LABELS[data.fund]}</Fact>
      {data.status === 'batal' ? <Fact term="Status">Sudah dibatalkan juga: {data.voidReason}</Fact> : null}
    </dl>
  );
}
