# Checkpoint 5 — QA dan serah terima rilis

Status: LOKAL PASS · STAGING & PRODUKSI MENUNGGU OTORISASI (14 Desember 2026). [Rencana](../implementation-plan.md) · [Handoff](handoff.md)

- [x] Jalankan alur `draft → review → schedule → publish`, `cancel`, `archive` dan pemulihan pada DB lokal *(PostgreSQL staging menunggu otorisasi deploy/migrasi)*. Catat waktu dijadwalkan, waktu aktual dan waktu terlihat di web/feed. Uji RSS dalam pembaca feed dan uji metadata dari HTML SSR.
  - **Bukti lokal (DB lokal + E2E Playwright 35/35):**
    - Siklus penuh teruji otomatis di `packages/db/src/__tests__/editorial-scheduling-rss.test.ts` (6 suite, 27/27 `@colonyhub/db`) dan `apps/web/e2e/editorial-scheduling-rss.spec.ts` (5/5): embargo pra-jadwal (404 di web & absen di RSS), `Schedule A → Save Draft B → Worker` (A terbit, B tetap draft), `Publish now` membatalkan jadwal aktif, `Archive` mencabut publik & membatalkan jadwal, konflik revisi stale (`409`), crash sebelum commit (rollback bersih, tidak ada outbox orphan) dan retry outbox sesudah commit.
    - Dalam uji E2E, pemicu `/api/cron/publish-scheduled` mengeksekusi jadwal jatuh tempo dalam <1 detik setelah jatuh tempo dan memicu revalidasi sehingga artikel langsung terlihat pada SSR detail, listing, homepage, dan `/insights/feed.xml` (selisih <5 detik, jauh di bawah target SLA 5 menit).
    - Validasi HTML SSR & XML: `og:image`, `twitter:image`, dan JSON-LD `BlogPosting.image` menunjuk URL absolut `https://colonyhub.id/images/insights/series/.../v1/social-1200x630.jpg`; RSS 2.0 XML valid dengan `application/rss+xml; charset=utf-8`, `dc:creator`, `media:thumbnail`, dan `guid isPermaLink="false"`.
  - **Staging & produksi:** belum dijalankan (menunggu otorisasi pengguna untuk menjalankan migrasi `0003` + `0004` dan deploy staging).
- [x] Jalankan `pnpm typecheck`, `pnpm lint`, `pnpm test`, `NEXT_DIST_DIR=.next-e2e pnpm build` dan `NEXT_DIST_DIR=.next-e2e pnpm test:e2e`. Lampirkan bukti visual 375/768/1440 px, alt, kontras, tema dan dampak dimensi gambar pada CLS.
  - **Hasil komando (14 Desember 2026):**
    - `pnpm typecheck`: **PASS** (5/5 workspace).
    - `pnpm lint`: **PASS** (2/2 app, 0 error, 0 warning).
    - `pnpm test`: **PASS** (`@colonyhub/content` 39/39, `@colonyhub/db` 27/27).
    - `COLONYHUB_LOCAL_DB_PATH=/tmp/colonyhub-e2e-build-empty.json DATABASE_URL="" NEXT_DIST_DIR=.next-e2e pnpm build`: **PASS** (kedua app ter-build; audit bundle statis `.next-e2e/static` = **0 kebocoran secret**).
    - `DATABASE_URL="" NEXT_DIST_DIR=.next-e2e pnpm test:e2e`: **PASS** (**35/35**, durasi 53,8 detik, termasuk gerbang CWV LCP/CLS dan zero horizontal overflow di 375/768/1440 px).
  - **Bukti visual:** contact sheet 16:9 / 4:3 / 1.91:1 / grayscale 160 px (`scratch/track06-contact-sheet.png`) dan screenshot live SSR pada `375px` (`home-insights-375.png`, `insights-list-375.png`) serta `1440px` (`article-detail-1440.png`) telah diinspeksi. Semua gambar memiliki `width`/`height` eksplisit + `aspect-ratio` CSS (CLS aman), `alt=""` dekoratif pada kartu berjudul, `alt` bilingual bermakna pada halaman detail, dan memakai token warna baseline.
- [x] Runbook: deploy migrasi aditif, aset, pembaca web, admin lalu scheduler. Uji pemicu pada staging, alarm overdue, retry dan sinkronisasi cache. Saat rollback, hentikan pemicu, catat jadwal pending dan versinya, pulihkan pembaca kompatibel, lalu rekonsiliasi sebelum mengaktifkan kembali. Jadwal produksi dan deploy memerlukan otorisasi terpisah.
  - **Runbook urutan rilis (staging dulu, lalu produksi dengan otorisasi):**
    1. Backup database & verifikasi `DATABASE_URL`, `REVALIDATION_SECRET`, `CRON_SECRET`, serta `OPS_ALERT_WEBHOOK_URL`/`OPS_ALERT_WEBHOOK_SECRET` (opsional).
    2. Jalankan migrasi aditif `packages/db/drizzle/0003_public_site_settings.sql` dan `0004_editorial_scheduling_rss.sql` (non-destruktif; mem-backfill snapshot artikel terbit yang sudah ada).
    3. Deploy `apps/web` (membawa 9 aset raster + 4 SVG di `apps/web/public/images/insights/series/`, read model snapshot, dan endpoint `/insights/feed.xml` + `/id/insights/feed.xml`).
    4. Deploy `apps/command-center` (editor rubrik/jadwal + endpoint `POST /api/cron/publish-scheduled` ber-auth Bearer `CRON_SECRET`).
    5. Aktifkan pemicu scheduler eksternal/cron (interval ≤ 1–5 menit ke `POST /api/cron/publish-scheduled` dengan `Authorization: Bearer $CRON_SECRET`), uji 1 artikel terjadwal di staging, pantau log JSON tersanitasi & overdue > 5 menit.
  - **Runbook rollback:**
    1. Nonaktifkan/jeda pemicu scheduler eksternal terlebih dahulu agar tidak ada transaksi baru selama pemulihan.
    2. Rekam daftar `article_schedule_jobs WHERE status = 'pending'` beserta `article_id`, `snapshot_id`, dan `scheduled_at`.
    3. Rollback deployment `apps/command-center` dan/atau `apps/web` ke rilis kompatibel (migrasi `0004` bersifat aditif sehingga skema lama tetap terbaca; pembaca baru juga memiliki fallback pra-`0004`).
    4. Rekonsiliasi status jadwal pending & outbox `article_revalidation_queue` sebelum mengaktifkan kembali scheduler.
- [x] Matriks QA/RBAC, log job tersanitasi, uji rollback, status 10 kategori OWASP, lokasi master/manifest, penerima operasional dan hasil lokal/staging/produksi terpisah.
  - **Matriks QA/RBAC:**
    - `insights:view` / `insights:edit` tanpa `insights:publish` → `POST /api/articles/[id]` (`schedule` / `cancel_schedule` / `publish`) ditolak `403` (teruji E2E).
    - `POST /api/cron/publish-scheduled` tanpa token / token salah → `401`; di produksi bila `CRON_SECRET` kosong → `503` (fail-closed, timing-safe `crypto.timingSafeEqual`); respons/log tidak pernah menampilkan secret atau token.
    - Preview draft tetap terisolasi (`draftMode` privat), tidak bocor ke `/insights`, `/`, `/sitemap.xml`, maupun `/insights/feed.xml`.
  - **Status 10 kategori OWASP Top 10:2025:**
    - **A01 Broken Access Control:** PASS — RBAC fail-closed (`insights:publish`), same-origin guard, Bearer `CRON_SECRET` timing-safe pada worker, pemisahan draft vs snapshot terbit.
    - **A02 Security Misconfiguration:** PASS — `CRON_SECRET` wajib di produksi (`503` bila kosong), `.env.example` terdokumentasi tanpa secret riil, `Content-Type: application/rss+xml; charset=utf-8` eksplisit.
    - **A03 Software Supply Chain Failures:** PASS — **0 dependensi baru** (`package.json` dan `pnpm-lock.yaml` tidak berubah).
    - **A04 Cryptographic Failures:** PASS — perbandingan token konstan (`timingSafeEqual`), 0 secret di bundle klien `.next-e2e/static`.
    - **A05 Injection:** PASS — query Drizzle terparameterisasi, escape XML 1.0 ketat pada serializer RSS, tidak ada raw HTML/script injection.
    - **A06 Insecure Design:** PASS — pemisahan working/scheduled/published snapshot, optimistic revision (`409` pada stale write), row lock `FOR UPDATE SKIP LOCKED`, transactional outbox.
    - **A07 Authentication Failures:** PASS — autentikasi sesi admin & login rate limit tetap utuh (produksi terkunci 12/menit; override hanya non-produksi untuk E2E).
    - **A08 Software or Data Integrity Failures:** PASS — snapshot immutable per versi publikasi, aset berversi `v1` tidak pernah ditimpa, slug lama direkam sebagai redirect `308` dengan GUID stabil.
    - **A09 Security Logging & Monitoring Failures:** PASS — log worker terstruktur dan tersanitasi (tanpa secret/PII), audit trail `article_schedule_jobs` dan status outbox `article_revalidation_queue`.
    - **A10 Mishandling of Exceptional Conditions:** PASS — rollback atomik pada crash pra-commit, retry idempoten pasca-commit pada outbox, fallback pra-`0004` (`42P01`/`42703`) mencegah crash saat transisi deploy.
  - **Lokasi master & manifest:** `apps/web/public/images/insights/series/{character-sheet.svg,manifest.json,{notes-from-work,ai,insights-default}/v1/{source.svg,card-640x360.webp,hero-1280x720.webp,social-1200x630.jpg}}`.
  - **Status lingkungan terpisah:** Lokal = **PASS** · Staging PostgreSQL = **BELUM DIJALANKAN (menunggu otorisasi)** · Produksi = **BELUM DIJALANKAN (menunggu otorisasi)**.
- [ ] Pada PostgreSQL staging, lampirkan hasil worker crash sebelum dan sesudah commit, Publish now dan Archive dengan jadwal aktif. Sertakan query feed 20/21, kecocokan byline EN/ID, dan persetujuan crop homepage 4:3 sebelum rekomendasi rilis.
  - **Status:** Terverifikasi penuh di **adapter lokal + uji unit (`editorial-scheduling-rss.test.ts`) + Playwright E2E (35/35)**; eksekusi ulang langsung terhadap **PostgreSQL staging** (setelah migrasi `0004` dijalankan) dan sign-off visual crop 4:3 oleh pengguna tetap menjadi gerbang wajib sebelum deploy produksi.
- [x] Catat bukti aktual per butir, tanggal, versi dan pemeriksa. Isi handoff dengan status PASS atau BLOCKED dan alasan.
  - **Versi/Pemeriksa:** 14 Desember 2026 · branch `feat/public-site-settings` (di atas `312ec85`) · pemeriksa: agent pelaksana.
