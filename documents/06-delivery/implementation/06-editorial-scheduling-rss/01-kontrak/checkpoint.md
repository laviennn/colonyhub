# Checkpoint 1 — Kontrak editorial

Status: **PASS**, 14 Desember 2026. [Rencana](../implementation-plan.md) · [Handoff](handoff.md)

- [x] Inventaris article API (`/api/articles`, `/api/articles/[id]`, `/api/articles/[id]/preview`), schema (`articles`, `article_slug_redirects`), CMS adapter (`apps/web/src/lib/cms.ts`), filter 5 kategori (`strategy`, `design`, `engineering`, `growth`, `field-notes`), slug & revalidasi selesai dan terekam pada [handoff](handoff.md).
- [x] Registry rubrik terpisah dari kategori ditambahkan di `packages/content/src/editorial-series.ts` dengan 3 key awal (`notes-from-work`, `ai`, `insights-default`), label EN/ID, manifest sampul berversi (`notes-from-work:v1`, `ai:v1`, `insights-default:v1`), dan helper `normalizeArticleTags`. Satu rubrik utama menentukan satu `coverKey`; tag tidak pernah memengaruhi gambar; key kosong/tak dikenal jatuh ke `insights-default` tanpa menebak dari judul.
- [x] Serializer RSS 2.0 bersama ditambahkan di `packages/content/src/rss.ts` (escape XML, UTF-8, `dc:creator`, `media:thumbnail`, GUID `urn:colonyhub:article:{articleId}`, batas 20 item, valid saat feed kosong).
- [x] Tes unit `packages/content/src/__tests__/editorial-series-rss.test.ts` lulus (`9/9`, total `@colonyhub/content`: **39/39 lulus**): mencakup Notes From Work bertag `ai`, artikel AI tanpa tag, data lama/key kosong, EN & ID, 5 kategori termasuk `field-notes`, serta fixture EN/ID RSS (`Reading a proof` / `Membaca lembar proof`).
- [x] Matriks transisi revisi kerja / snapshot jadwal / versi publik serta backfill artikel lama terdokumentasi di [handoff](handoff.md) dan migrasi aditif `packages/db/drizzle/0004_editorial_scheduling_rss.sql`.
- [x] Pemeriksaan: `pnpm --filter @colonyhub/content test` (39/39) & `pnpm --filter @colonyhub/content typecheck` lulus pada 14 Desember 2026 oleh Antigravity.
