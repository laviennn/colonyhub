# Checkpoint 5 — QA, penerapan dan pemulihan

Status: **LOKAL PASS (TERMASUK A07, A09 & A11Y) · STAGING DAN PRODUKSI MENUNGGU OTORISASI**, 13 Desember 2026. [Rencana induk](../implementation-plan.md) · [Handoff fase](handoff.md)

**Prasyarat:** Checkpoint 4 lulus dan handoff tersedia.

**Lokasi kerja:** `apps/web/e2e/public-site-settings.spec.ts`, `apps/web/e2e/phase4-qa-release.spec.ts`, `apps/web/playwright.config.ts`, `apps/command-center/src/lib/ops-alert.ts`, `apps/command-center/src/components/{LoginForm,SiteSettingsClient}.tsx`, `apps/command-center/src/app/login/page.tsx`, `packages/db/src/seed.ts`, unit suite `packages/content` dan `packages/db`, dokumen fase ini.

## Langkah pelaksanaan

- [x] Rangkaian default → draft → publish → konflik → restore → A07 login production guard → navigasi keyboard tab & a11y error linkage dijalankan otomatis di build produksi lokal (`next start`), termasuk HTML mentah tanpa JS, OG/Twitter, chat mobile 375px dan seluruh suite lama (parity screenshot, keyboard, reduced motion, consent dan tracking, CWV lab homepage). **Staging belum** (perlu deployment preview dengan DB staging).
- [x] Matriks OWASP diisi penuh di bawah (termasuk penutupan A07 dev-login/seed hardening dan A09 operational alerting webhook).
- [ ] Runbook di [handoff](handoff.md); eksekusi staging/produksi menunggu otorisasi.
- [x] **Bukti penerimaan lokal:** seluruh suite lulus, sebelum/sesudah restore identik, 10 kategori OWASP ditinjau dan teruji, smoke EN/ID homepage dan halaman dalam, 0 kebocoran secret/kredensial dev di bundle klien.

## Hasil perintah (lokal, berurutan, 13 Desember 2026)

Environment: macOS (Darwin 25.6), Node 22.22.0, pnpm 10.34.9, Next.js 15.5.29, Playwright (Chrome). `DATABASE_URL` diisolasi kosong pada `playwright.config.ts` (store JSON sekali pakai, `workers: 1`), `REVALIDATION_SECRET` khusus uji. Branch `feat/public-site-settings` di atas `312ec85`.

| Perintah | Hasil |
|---|---|
| `pnpm typecheck` | 5/5 task lulus |
| `pnpm lint` | 2/2 lulus, 0 warning |
| `pnpm test` | content 30/30, db 21/21 termasuk audit `sync_alert` (suite Postgres 22/22 dijalankan terpisah di F02) |
| Uji unit/integrasi `ops-alert.ts` (loopback HTTP webhook) | Lulus: menolak HTTP/kredensial di prod, tidak memicu di attempt 1, memicu webhook HTTP 202 di attempt 2, HMAC `x-colonyhub-signature` cocok, 0 kebocoran `REVALIDATION_SECRET` / `OPS_ALERT_WEBHOOK_SECRET` / query |
| `NEXT_DIST_DIR=.next-e2e pnpm build` | Lulus (web + command-center) + grep `static/` kedua app untuk kredensial dev & secret → **0 file** |
| `NEXT_DIST_DIR=.next-e2e pnpm test:e2e` | **30/30 lulus** (43.5s, deterministik dengan `workers: 1` & `DATABASE_URL: ''`) |

Kegagalan dan retest yang diselesaikan:
1. **Run 1 (12 Des):** PATCH sah dijawab 403 di `next start` karena `request.url` memakai `localhost` sementara klien memakai `127.0.0.1`. Perbaikan: guard same-origin juga menerima origin dari header Host / `x-forwarded-host`.
2. **Run 2 (12 Des):** tes tracking phase 3 gagal karena store e2e terhapus oleh worker Playwright. Perbaikan: reset hanya di proses runner utama (`TEST_WORKER_INDEX` kosong).
3. **Finalisasi (13 Des):** setelah quick-fill dev dihapus dari build produksi (A07), `phase4-qa-release.spec.ts` yang sebelumnya mengklik tombol dev-fill `'admin'` diperbarui agar mengisi Email/Password langsung; selain itu `playwright.config.ts` kini memaksa `DATABASE_URL: ''` dan `workers: 1` agar tidak pernah menyentuh `.env.local` Postgres maupun mengalami race condition pada shared local JSON store.

## Matriks OWASP Top 10:2025

| Risiko | Bukti | Status |
|---|---|---|
| A01 Broken Access Control | Matriks 15 kasus F03 (sesi kosong, role tanpa grant, view, edit-only, lintas origin, tanpa Origin) + e2e "fail-closed" | Lulus lokal |
| A02 Security Misconfiguration | Web 503 dan Command Center menolak kirim saat `VERCEL_ENV=production` dengan secret kosong atau default dev; callback memakai `PUBLIC_WEB_URL` dari env; `.env.example` diperbarui (hapus `NEXT_PUBLIC_WHATSAPP_NUMBER`, tambah variabel `OPS_ALERT_*`) | Lulus lokal; **env staging/produksi diperiksa saat runbook rilis** |
| A03 Supply Chain | Tidak ada dependensi baru; `pnpm-lock.yaml` dan semua `package.json` tanpa diff | Lulus |
| A04 Cryptographic Failures | Secret hanya di env server; webhook alert memakai tanda tangan HMAC-SHA256 (`x-colonyhub-signature`) bukan secret mentah; grep bundle `static/` kedua app untuk secret/nama env/kredensial dev → 0 file; perbandingan secret timing-safe | Lulus lokal; HTTPS/cookie produksi tidak berubah dari sebelumnya |
| A05 Injection | Skema strict, query Drizzle terparameterisasi, escape `<title>`/meta (`"`, `<b>`), `serializeJsonLd` meng-escape `</script>`, URL sosial hanya https + host persis, URL webhook menolak kredensial & HTTP di produksi | Lulus (unit + e2e) |
| A06 Insecure Design | Pemisahan edit/publish, diff sebelum publish, konfirmasi wajib di server (428) bila WhatsApp/email berubah, restore sebagai versi baru | Lulus |
| A07 Authentication Failures | Sesi setelah logout → 401 pada mutasi; quick-fill dev dipisah ke server-only (`NODE_ENV === 'development' && VERCEL_ENV !== 'production' && !hasDatabaseUrl()`), e2e memastikan `/login` produksi tidak merender `Dev fill:` maupun password dev; `packages/db/src/seed.ts` menolak seed akun `.local` di produksi (mendukung `INITIAL_ADMIN_EMAIL`/`INITIAL_ADMIN_PASSWORD` min 12 karakter) | Lulus lokal; **cek keberadaan akun `.local` di DB produksi masuk langkah wajib runbook rilis** |
| A08 Data Integrity | CAS, row lock, operationId unik, replay idempoten, versi immutable (unit Postgres + e2e) | Lulus |
| A09 Logging and Alerting | Audit aktor/aksi/field/versi/hasil/correlation untuk simpan, publish, restore, sync, `sync_alert`, dan setiap penolakan; `ops-alert.ts` mengirim log JSON terstruktur + webhook HTTPS bertanda tangan HMAC saat sync gagal berulang (≥ threshold default 2) tanpa token/secret, disertai banner `role="alert"` di UI admin; diuji dengan loopback HTTP receiver | Lulus lokal |
| A10 Exceptional Conditions | JSON tidak valid 400, body besar 413, draft korup tanpa commit parsial, callback gagal → `failed` + alert berulang + retry, DB gagal → snapshot terakhir/baseline | Lulus lokal; timeout DB nyata belum disimulasikan |

## Aksesibilitas & copy UI editor (dituntaskan 13 Desember 2026)

- Navigasi keyboard WAI-ARIA tabs pada `SiteSettingsClient.tsx`: roving `tabIndex`, `ArrowRight`/`ArrowLeft`/`ArrowDown`/`ArrowUp` (wrap), `Home`, `End`, `tabIndex={0}` pada `tabpanel` aktif.
- Keterhubungan error pembaca layar: `aria-describedby` memuat `${id}-error` saat field tidak valid, pesan error `role="alert"`, feedback error `role="alert"` + `aria-live="assertive"` (info/ok `role="status"` + `aria-live="polite"`). Diverifikasi di E2E.
- Copy UI bersih dari em dash (`—`) sesuai aturan repo R-02.

## Yang belum dijalankan (di luar lingkungan lokal)

- Staging: migrasi `0003`, publish/restore, verifikasi `OPS_ALERT_WEBHOOK_URL`, smoke EN/ID.
- Produksi: menunggu otorisasi rilis (termasuk pemeriksaan akun `.local` di DB produksi).
- Perbandingan waktu respons/CWV terhadap baseline produksi yang sama saat staging/cutover.
