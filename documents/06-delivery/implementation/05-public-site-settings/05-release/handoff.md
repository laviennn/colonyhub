# Handoff 5 — QA, penerapan dan pemulihan

Status: **FINAL LOKAL · SIAP COMMIT & RILIS STAGING/PRODUKSI**, 13 Desember 2026. [Checkpoint](checkpoint.md) · [Rencana](../implementation-plan.md)

**Masukan:** [Handoff fase sebelumnya](../04-web/handoff.md)

| Catatan serah terima | Isi |
|---|---|
| Tanggal, pelaksana, penerima, branch/revisi | 13-12-2026 · Antigravity (lanjutan dari Claude 12-12-2026) · pemilik repo · `feat/public-site-settings` |
| Ringkasan QA | Lokal lulus penuh: typecheck 5/5, lint 2/2 (0 warning), unit (content 30/30, db 21/21 + Postgres 22/22 di F02), uji webhook `ops-alert` A09 lulus, build produksi + audit bundle klien 0 kebocoran secret/dev-cred, Playwright E2E **30/30 lulus** |
| Versi aplikasi/migrasi | Migrasi baru `packages/db/drizzle/0003_public_site_settings.sql` (aditif: dua tabel baru, tidak mengubah tabel lama) |
| Penutupan item terbuka (13-12-2026) | A07 (quick-fill dev dipindah ke server-only + `seed.ts` tolak akun `.local` di prod), A09 (`ops-alert.ts` log terstruktur + webhook HTTPS HMAC + audit `sync_alert` + banner UI), a11y editor (roving `tabIndex`, panah/Home/End antar-tab, `aria-describedby` error linkage, bebas em dash), `.env.example` diperbarui, Playwright `DATABASE_URL: ''` & `workers: 1` |
| Pemilik operasional | Belum ditetapkan (usul: superadmin Command Center) |
| Status rilis | Siap commit & push ke branch `feat/public-site-settings`; staging & produksi menunggu otorisasi |

## Runbook usulan

1. Backup DB produksi dan uji restore backup ke staging.
2. Periksa tabel `users` di DB produksi: pastikan tidak ada akun `.local` (`admin@colonyhub.local`, `reviewer@`, `editor@`); jika ada, hapus atau ganti dengan akun resmi dan password kuat.
3. Terapkan `0003_public_site_settings.sql` ke staging, lalu produksi (aditif; aman sebelum kode baru dideploy).
4. Pastikan `REVALIDATION_SECRET` (bukan default dev) dan `PUBLIC_WEB_URL` terisi di kedua project. Hapus `NEXT_PUBLIC_WHATSAPP_NUMBER` bila masih ada. Opsional (disarankan): set `OPS_ALERT_WEBHOOK_URL` (HTTPS) dan `OPS_ALERT_WEBHOOK_SECRET` di Command Center untuk notifikasi gagal sync berulang.
5. Deploy `apps/web` lebih dulu: tanpa versi terbit, web memakai baseline (nilai sama dengan sekarang). Lalu deploy `apps/command-center`.
6. Di staging: beri grant `site-settings` ke role yang perlu, ubah satu title, publish, cek HTML `/` dan `/id`, restore default, cek lagi.
7. Produksi hanya setelah otorisasi. Smoke: `curl` title, CTA header, link `wa.me`, `llms.txt`.

**Pemulihan:** tujuan salah → menu Site Settings › History › Restore versi sebelumnya (atau "Restore defaults"), pastikan status "up to date", cek HTML dan href kedua locale. Sinkronisasi gagal → Retry sync (jika gagal ≥ 2 kali, alert operasional tercatat di log/audit/webhook). Aplikasi gagal → rollback deployment; tabel versi tetap untuk investigasi dan kompatibel dengan kode lama (kode lama tidak membacanya).

## Yang tersisa (hanya fase rilis / otorisasi)

- Commit & push `feat/public-site-settings` (jangan campur draft `06-editorial-scheduling-rss/` jika ingin PR Track 05 bersih terpisah).
- Eksekusi runbook staging dan produksi setelah otorisasi pemilik repo (termasuk verifikasi DB produksi terhadap akun `.local`).
