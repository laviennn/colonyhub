# Checkpoint 3 — Editor, versi dan penerbitan

Status: **PASS**, 14 Desember 2026. [Rencana](../implementation-plan.md) · [Handoff](handoff.md)

- [x] Migrasi aditif `packages/db/drizzle/0004_editorial_scheduling_rss.sql`, `packages/db/src/schema.ts`, dan `packages/db/src/repository.ts` menyimpan snapshot immutable (`article_snapshots`), jadwal (`article_schedule_jobs` dengan unique partial index satu pending job per artikel), antrean revalidasi persisten (`article_revalidation_queue`), kolom `series_key`, `revision`, `published_snapshot_id`, `scheduled_snapshot_id`, `scheduled_at` (UTC), serta backfill otomatis artikel terbit lama. Perilaku identik diterapkan pada store lokal JSON dan dilengkapi fallback pra-`0004` zero-downtime.
- [x] `ArticleEditorClient.tsx` dan `/api/articles` + `/api/articles/[id]` diperluas: pilih rubrik (dengan preview sampul & `coverKey`), input tag opsional, pilih tanggal/jam berlabel **WIB (Asia/Jakarta)**, aksi **Schedule / Reschedule / Cancel Schedule** dengan pemeriksaan `insights:publish` dan same-origin di server, optimistic `expectedRevision` (409 conflict), pemisahan tautan RSS publik dari preview draft privat, serta status jadwal EN/ID independen.
- [x] Endpoint pemicu worker `apps/command-center/src/app/api/cron/publish-scheduled/route.ts` dibatasi `CRON_SECRET` (timing-safe; 503 di produksi jika kosong/default, 401 jika salah). `runDueArticleSchedules` menggunakan jam server, urutan lock konsisten (`articles` -> `article_schedule_jobs`) + `FOR UPDATE SKIP LOCKED` di PostgreSQL, memverifikasi ulang jadwal/snapshot setelah lock, menangani redirect slug, dan memasukkan 1 baris outbox revalidasi persisten per operasi. `flushArticleRevalidationQueue` menjalankan HTTP revalidasi setelah commit secara idempoten.
- [x] Seluruh skenario kritis teruji otomatis di `packages/db/src/__tests__/editorial-scheduling-rss.test.ts` (6 suite, total `@colonyhub/db`: **27/27 lulus**):
  - Jam beku sebelum/tepat/sesudah batas, dua worker, catch-up setelah outage
  - `Jadwalkan A -> Simpan Draft B -> Worker`: sebelum terbit versi lama tetap live, sesudahnya publik baca A (redirect slug v0 -> a) dan editor tetap memegang draft B
  - `Publish now B` membatalkan jadwal A; `Archive` membatalkan jadwal aktif & menolak revisi kedaluwarsa (`RevisionConflictError`)
  - `Cancel` & `Reschedule` mempertahankan draft/versi live; EN dan ID terbit independen
  - Worker crash sebelum commit (`_simulateCrashBeforeCommit: true`): 0 perubahan parsial, worker kedua menyelesaikan sekali dengan 1 snapshot & 1 antrean revalidasi
  - Callback HTTP gagal pasca-commit: status `failed`, retry idempoten menuntaskan invalidasi tanpa menerbitkan ulang atau mengubah `publishedAt`
- [x] Diperiksa pada 14 Desember 2026 oleh Antigravity (`pnpm --filter @colonyhub/db test`, `pnpm typecheck`, `pnpm lint`).
