# Checkpoint 3 — Menu admin, API dan alur editorial

Status: **PASS (lokal)**, 12 Desember 2026. [Rencana induk](../implementation-plan.md) · [Handoff fase](handoff.md)

**Prasyarat:** Checkpoint 2 lulus dan handoff tersedia.

**Lokasi kerja:** `packages/db/src/menus.ts`; `apps/command-center/src/app/{site-settings,api/site-settings}/`; `components/SiteSettingsClient.tsx`, `components/AppShell.tsx` (ikon), `lib/request-guard.ts` (baru), `app/command-center.css` (`.cc-ss*`).

## Langkah pelaksanaan

- [x] Menu `site-settings` (view/edit/publish) terdaftar di `ADMIN_MENUS`; superadmin otomatis, role kustom fail-closed. Urutan guard API: sesi (401) → same-origin untuk mutasi (403, diaudit) → izin per aksi (403, diaudit) → rate limit 30/menit per pengguna → batas body 64 KB (413) → skema strict (400 + issue per field) → `expectedRevision` (409 + snapshot) → `operationId`. Error 500 generik dengan correlation ID, tanpa detail DB.
- [x] Tab SEO, CTA, Kontak & sosial, Riwayat. Pemilih halaman/locale/slot dari registry, badge Default/Custom, reset per field, penghitung karakter, preview hasil pencarian dan kartu berbagi, preview tombol + href akhir, nilai efektif kontak. Panel "Review & publish" berisi diff seluruh nilai efektif (termasuk href per locale), peringatan editorial dan konfirmasi pengalihan lead. Status draft/live/sinkron, retry sync, riwayat versi, restore dan restore default, log aktivitas.
- [x] **Bukti penerimaan:** matriks izin diuji lewat API langsung (tabel di bawah). Editor dengan hak edit menyimpan draft tanpa dampak publik. Revisi basi → 409 dan input di formulir tetap. Publish menampilkan versi baru dan tujuan yang dipilih.
- [x] Bukti direkam di bawah.
- [x] Handoff dilengkapi.

## Catatan verifikasi

Uji di dev lokal (store JSON sekali pakai, `DATABASE_URL` kosong), lalu diulang otomatis di build produksi lewat `apps/web/e2e/public-site-settings.spec.ts`.

| # | Kondisi | Hasil |
|---|---|---|
| 1 | Tanpa sesi, GET | 401 |
| 2–3 | Role kustom tanpa grant, GET / PATCH | 403 / 403 (diaudit `site-settings:edit`) |
| 4–5 | Grant view saja, GET / PATCH | 200 / 403 |
| 6–7 | Grant view+edit, PATCH / POST publish | 200 / 403 (diaudit `site-settings:publish`); title publik tidak berubah |
| 8 | Superadmin, Origin `https://evil.example` | 403 (diaudit `origin`) |
| 9 | Superadmin tanpa Origin dan tanpa `sec-fetch-site` | 403 |
| 10 | Body 70 KB | 413 |
| 11 | URL `javascript:` + key asing | 400 dengan issue per field |
| 12 | Sesi setelah logout | 401 |
| 13 | Publish ubah WhatsApp tanpa `confirmLeadRouting` | 428, menyebut `contact.whatsappDigits` |
| 14 | PATCH dengan revisi basi | 409 `conflict: true` |
| 15 | Replay publish dengan `operationId` sama | 200 `replayed: true`, tetap satu versi |

UI (pane browser, 1280px dan 375px): edit title → simpan draft ("revision 1 · 12 unpublished changes") → ubah WhatsApp dan tujuan CTA header → review diff → centang konfirmasi → publish ("Version 1 is live"). URL Instagram di host palsu ditolak inline. Fokus keyboard tampil (outline 2px Deep Indigo), setiap input berlabel, tidak ada overflow horizontal di 375px. Gaya baru tidak menambah animasi.

Perbaikan selama verifikasi: preview kini menerapkan setiap edit yang valid meski field lain error; teks gambar berbagi tidak lagi terpecah; daftar nilai efektif ditumpuk agar terbaca di kolom sempit; tab tidak terbungkus atau terpotong di 375px; guard same-origin juga menerima header Host (di `next start`, `request.url` bisa memakai `localhost` saat browser memakai `127.0.0.1`).

Belum: navigasi panah antar-tab (tab kini dijangkau dengan Tab biasa); uji dengan pembaca layar; review manusia.
