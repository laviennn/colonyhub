# Handoff 4 — Integrasi web dan RSS

Status: PASS (14 Desember 2026). [Checkpoint](checkpoint.md) · [Rencana](../implementation-plan.md)

**Bukti khusus fase ini.** Parser XML RSS 2.0 teruji untuk `&`, tanda kutip, UTF-8, konten kosong, batas 20/21, GUID stabil setelah rename slug (`308`), pemisahan EN/ID, dan timestamp RFC 2822. Embargo pra-jadwal (404 di web & absen di RSS) hingga pasca-worker (kecocokan snapshot A, cover `social-1200x630.jpg`, dan `dc:creator` byline antara halaman detail SSR, metadata OG/JSON-LD, dan RSS) lulus E2E Playwright.

**Lampiran penerimaan.**
- **Query terbatas PostgreSQL (`packages/db/src/repository.ts` -> `listRssFeedArticles`):** proyeksi eksplisit hanya kolom `{ articleId, locale, slug, title, dek, authorName, seriesKey, coverKey, publishedAt }` (tanpa `blocks_json`), filter `status = 'published'` & `publishedSnapshotId IS NOT NULL`, `ORDER BY publishedAt DESC, articleId DESC LIMIT 20` di atas index `articles_rss_published_idx` (`0004_editorial_scheduling_rss.sql`).
- **Batas 20/21 & konsistensi:** `packages/db/src/__tests__/editorial-scheduling-rss.test.ts` membuat 21 artikel terbit dengan `publishedAt` identik, memverifikasi hanya 20 teratas (tie-breaker `articleId DESC`) yang kembali dan konsisten pada pemanggilan berulang; locale draft-only mengembalikan `[]`.
- **Validasi XML EN/ID & `dc:creator`:** `packages/content/src/__tests__/editorial-series-rss.test.ts` dan `apps/web/e2e/editorial-scheduling-rss.spec.ts` memverifikasi `<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/" xmlns:atom="http://www.w3.org/2005/Atom">`, `<dc:creator>` cocok 1:1 dengan `authorName` snapshot terbit EN dan ID, serta `<guid isPermaLink="false">urn:colonyhub:article:{articleId}</guid>`.

| Catatan untuk penerima | Hasil aktual |
|---|---|
| Pemilik, tanggal, penerima dan revisi | Pelaksana Track 06 · 14 Desember 2026 · penerima: Fase 5 QA & rilis · branch `feat/public-site-settings` (di atas `312ec85`). |
| File, aset, kontrak atau keputusan yang diserahkan | `apps/web/src/lib/cms.ts`, `apps/web/src/views/{HomePageView,InsightsPageView,ArticleDetailPageView}.tsx`, `apps/web/src/components/LocaleShell.tsx`, `apps/web/src/app/(en)/layout.tsx`, `apps/web/src/app/(id)/layout.tsx`, `apps/web/src/app/(en)/insights/feed.xml/route.ts`, `apps/web/src/app/(id)/id/insights/feed.xml/route.ts`, `apps/web/src/app/api/revalidate/route.ts`, `packages/ui/src/styles/{homepage,pages}.css`. |
| Bukti review atau pengujian beserta cara mengulang | `pnpm test` (`@colonyhub/content` 39/39, `@colonyhub/db` 27/27), `pnpm lint` (2/2, 0 warning), `COLONYHUB_LOCAL_DB_PATH=/tmp/colonyhub-e2e-build-empty.json DATABASE_URL="" NEXT_DIST_DIR=.next-e2e pnpm build` (PASS), `DATABASE_URL="" NEXT_DIST_DIR=.next-e2e pnpm test:e2e` (35/35 PASS termasuk 5 skenario Track 06). |
| Penyimpangan dari brief dan risiko tersisa | Autodiscovery `<link rel="alternate" type="application/rss+xml">` dipasang pada `<head>` di `LocaleShell.tsx` agar tidak tertimpa `generateMetadata` halaman (tetap menghasilkan tag standar di `<head>`). Fallback baca pra-`0004` (`42P01`/`42703`) ditambahkan di `repository.ts` demi zero-downtime deploy sebelum migrasi dijalankan. |
| Status checkpoint, blocker dan tindakan pertama penerima | **PASS.** Tidak ada blocker lokal. Tindakan penerima Fase 5: lengkapi matriks QA/OWASP, dokumentasi runbook/rollback, dan tandai gerbang PostgreSQL staging & produksi menunggu otorisasi pengguna. |
