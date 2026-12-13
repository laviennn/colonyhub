# Handoff 1 — Kontrak editorial

Status: **PASS · DISERAHKAN**, 14 Desember 2026. [Checkpoint](checkpoint.md) · [Rencana](../implementation-plan.md)

## Kontrak `seriesKey`, `tags`, `coverKey` dan konsumen

- **Rubrik (terpisah dari 5 kategori browsing):** `notes-from-work` (EN: `Notes From Work` / ID: `Catatan Kerja`), `ai` (`AI`), `insights-default` (`Insights`).
- **Pemetaan sampul:** `resolveCoverKeyForSeries(seriesKey)` -> `notes-from-work:v1 | ai:v1 | insights-default:v1`. Snapshot menyimpan `coverKey` immutable agar master baru (`v2`) tidak mengubah artikel lama/terjadwal.
- **Tags:** opsional (`normalizeArticleTags`: lowercase, slug, unik, maks 10 tag × 40 karakter); lintas rubrik, **tidak pernah** mengubah `coverKey`.
- **Fallback data lama:** artikel tanpa `seriesKey` atau dengan key tak dikenal jatuh ke `insights-default` / `insights-default:v1` (tidak menebak dari judul). Migrasi `0004` melakukan backfill snapshot terbit untuk artikel lama berstatus `published` dengan menjaga `slug`, `published_at`, dan byline (`author_name`, `author_role`).
- **Target jadwal & RSS:** cron/pemicu terautentikasi `CRON_SECRET` pada `/api/cron/publish-scheduled` (interval hosting ≤ 5 menit atau external scheduler berinterval 1–5 menit); RSS 2.0 pada `/insights/feed.xml` (EN) dan `/id/insights/feed.xml` (ID), maks 20 item terbaru per locale (`publishedAt DESC, articleId DESC`), ringkasan (`dek`) + `dc:creator` + `media:thumbnail` + `guid isPermaLink="false"`.
- **Konsumen:** `HomePageView` (4:3 `card-640x360.webp`), `InsightsPageView` (16:9 `card-640x360.webp` + badge rubrik), `ArticleDetailPageView` (16:9 `hero-1280x720.webp`, OG/Twitter/JSON-LD `social-1200x630.jpg`), `/insights/feed.xml` & `/id/insights/feed.xml`, `ArticleEditorClient` (selector rubrik + preview sampul).

## Matriks transisi revisi kerja · snapshot jadwal · versi publik

| Aksi | Revisi kerja (`articles`) | Snapshot jadwal (`scheduledSnapshotId`) | Versi publik (`publishedSnapshotId`) |
|---|---|---|---|
| Save Draft / Review | Diperbarui, `revision + 1` | Tidak berubah | Tidak berubah (versi lama tetap tayang) |
| Schedule / Reschedule | `revision + 1`, simpan `scheduledAt` UTC | Snapshot immutable baru; job lama `superseded` | Tidak berubah sampai jatuh tempo |
| Cancel Schedule | `revision + 1`, hapus `scheduledAt` | `null`; job aktif `cancelled` | Tidak berubah |
| Publish Now | `revision + 1`, `status = 'published'` | `null`; job aktif `superseded` | Snapshot terbit baru + redirect slug jika berubah + antrean revalidasi |
| Worker Jatuh Tempo | Draft B (jika ada) dipertahankan; `revision + 1` | `null`; job `published` | Promosi snapshot jadwal A -> snapshot terbit + redirect slug + antrean revalidasi |
| Archive | `revision + 1`, `status = 'archived'` | `null`; job aktif `cancelled` | `null` (dicabut dari publik/RSS/sitemap) + antrean revalidasi |

| Catatan untuk penerima | Hasil aktual |
|---|---|
| Pemilik, tanggal, penerima dan revisi | Antigravity · 14-12-2026 · Fase 02 & 03 · branch `feat/public-site-settings` (di atas `312ec85`) |
| File, aset, kontrak atau keputusan yang diserahkan | `packages/content/src/editorial-series.ts`, `packages/content/src/rss.ts`, `packages/content/src/insights-fixtures.ts`, `packages/content/src/index.ts`, `packages/content/src/__tests__/editorial-series-rss.test.ts` |
| Bukti review atau pengujian beserta cara mengulang | `pnpm --filter @colonyhub/content test` (39/39) & `pnpm --filter @colonyhub/content typecheck` |
| Penyimpangan dari brief dan risiko tersisa | Tidak ada penyimpangan; konfigurasi interval cron produksi perlu disesuaikan dengan paket hosting Vercel atau scheduler eksternal terautentikasi |
| Status checkpoint, blocker dan tindakan pertama penerima | **PASS** · Tidak ada blocker · Lanjut Fase 02 (produksi aset) & Fase 03 (snapshot/worker) |
