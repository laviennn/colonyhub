# Handoff 3 — Editor, versi dan penerbitan

Status: **PASS · DISERAHKAN**, 14 Desember 2026. [Checkpoint](checkpoint.md) · [Rencana](../implementation-plan.md)

## Kontrak mutasi, worker & pemulihan

- **API Artikel (`/api/articles/[id]`):**
  - `GET`: mengembalikan `article`, `publishedSnapshot`, `scheduledSnapshot`, `activeJob`, `recentJobs`, `revalidationQueue`.
  - `PATCH`: menyimpan working revision (`seriesKey`, `tags`, `expectedRevision`); `status: 'published' | 'archived'` mensyaratkan `insights:publish`; revisi kedaluwarsa mengembalikan `409 { conflict: true, currentRevision }`.
  - `POST`: `{ action: 'schedule', scheduledAt, expectedRevision }` atau `{ action: 'cancel_schedule', expectedRevision }` — wajib `insights:publish` & same-origin.
- **Worker (`/api/cron/publish-scheduled`):**
  - Auth via `Authorization: Bearer <CRON_SECRET>` atau header `x-cron-secret`. Produksi wajib memiliki `CRON_SECRET` non-default (jika kosong -> `503`; jika salah -> `401`).
  - Transaksi DB atomik (`FOR UPDATE SKIP LOCKED` di Postgres) tidak pernah memanggil HTTP di dalam transaksi; invalidasi dijalankan pasca-commit via `flushArticleRevalidationQueue`.

| Catatan untuk penerima | Hasil aktual |
|---|---|
| Pemilik, tanggal, penerima dan revisi | Antigravity · 14-12-2026 · Fase 04 & 05 · branch `feat/public-site-settings` |
| File, aset, kontrak atau keputusan yang diserahkan | `packages/db/drizzle/0004_editorial_scheduling_rss.sql`, `packages/db/src/{schema,repository}.ts`, `packages/db/src/__tests__/editorial-scheduling-rss.test.ts`, `apps/command-center/src/app/api/articles/{route.ts,[id]/route.ts}`, `apps/command-center/src/app/api/cron/publish-scheduled/route.ts`, `apps/command-center/src/components/ArticleEditorClient.tsx`, `apps/command-center/src/app/articles/{[id],new}/page.tsx`, `.env.example` |
| Bukti review atau pengujian beserta cara mengulang | `pnpm --filter @colonyhub/db test` (27/27) + E2E `editorial-scheduling-rss.spec.ts` (termasuk embargo, Draft B isolation, RBAC 403, cron auth 401) |
| Penyimpangan dari brief dan risiko tersisa | Suite Postgres `0004` dijalankan pada staging saat rilis migrasi; uji lokal sudah memverifikasi penuh kontrak transaksi, crash rollback, dan retry outbox |
| Status checkpoint, blocker dan tindakan pertama penerima | **PASS** · Tidak ada blocker · Lanjut Fase 04 (integrasi web & RSS) |
