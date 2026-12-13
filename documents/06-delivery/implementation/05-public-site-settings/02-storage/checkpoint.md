# Checkpoint 2 — Penyimpanan dan versi

Status: **PASS (lokal + PostgreSQL disposable)**, 12 Desember 2026. [Rencana induk](../implementation-plan.md) · [Handoff fase](handoff.md)

**Prasyarat:** Checkpoint 1 lulus dan handoff tersedia.

**Lokasi kerja:** `packages/db/drizzle/0003_public_site_settings.sql` (baru, aditif), `packages/db/src/schema.ts`, `packages/db/src/repository.ts`, tes `packages/db/src/__tests__/public-settings.test.ts`.

## Langkah pelaksanaan

- [x] Namespace `public-site:v1` pada `site_settings` (draft, revisi, pointer versi terbit), terpisah dari tracking. Tabel immutable `site_settings_versions` (snapshot override, kind publish/restore, actor, operation_id unik, status sinkron pending/synced/failed) dan `site_settings_audit`. Padanan di store lokal; store lama tanpa key dibaca sebagai kosong.
- [x] `readPublishedSettings`, `readSettingsDraft`, `saveSettingsDraft`, `publishSettings`, `restoreSettings`, plus `listSettingsVersions`, `markSettingsVersionSync`, `recordSettingsAudit`, `listSettingsAudit`. Postgres: satu transaksi dengan `SELECT … FOR UPDATE` pada baris pointer, CAS revisi, unik `(namespace, operation_id)`. Lokal: tulis atomik sinkron. Restore membuat versi baru dan mereset draft.
- [x] **Bukti penerimaan:** DB kosong, store lama tanpa key, dua editor revisi sama (satu konflik), tiga simpan bersamaan (tepat satu sukses), replay publish identik (satu versi), publish revisi basi (konflik), draft korup → publish gagal dan versi aktif utuh, restore ke v1 dan ke default, restore versi tak dikenal (not_found), tracking tidak berubah. Suite yang sama dijalankan pada PostgreSQL 17 disposable.
- [x] Bukti direkam di bawah.
- [x] Handoff dilengkapi.

## Catatan verifikasi

| Item | Hasil |
|---|---|
| Perintah lokal | `DATABASE_URL= pnpm --filter @colonyhub/db test` → 21/21 (12 kontrak + 9 lama); suite Postgres dilewati tanpa env |
| Perintah Postgres | `PUBLIC_SETTINGS_TEST_DATABASE_URL=postgres://colony@localhost:55432/colony_settings_test pnpm --filter @colonyhub/db test` → 22/22 kontrak (12 lokal + 10 Postgres), migrasi 0000–0003 diterapkan ke DB sekali pakai |
| **Deviasi proses** | Tes fase ini ditulis **setelah** implementasi (bukan red-first seperti diminta rencana). Tes kemudian dijalankan hijau pada kedua adapter; tidak ada bukti kegagalan awal. |
| Environment | macOS, Node 22.22.0, PostgreSQL 17 lokal (port 55432, data di scratchpad), drizzle-orm 0.43 |
| Pemeriksa | Claude (pelaksana); review manusia belum |
