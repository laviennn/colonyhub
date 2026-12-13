# Checkpoint 4 — Metadata, CTA, kontak dan konsistensi cache

Status: **PASS (lokal, dev + build produksi)**, 12 Desember 2026. [Rencana induk](../implementation-plan.md) · [Handoff fase](handoff.md)

**Prasyarat:** Checkpoint 3 lulus dan handoff tersedia.

**Lokasi kerja:** `apps/web/src/lib/public-settings.ts` (baru), `components/{PublicSettingsProvider,CtaLink}.tsx` (baru), `LocaleShell`, `SiteHeader`, `SiteFooter`, `HeroSection`, `FloatingChat`, `CopyEmailButton`, 8 view, 12 route `(en)`/`(id)`, `llms.txt/route.ts`, `api/revalidate/route.ts`; `apps/command-center/src/lib/revalidate-web.ts`; `turbo.json`.

## Langkah pelaksanaan

- [x] Satu snapshot terbit per request (`React.cache`). 12 ekspor `metadata` statis diganti `generateMetadata`; title/description/OG/Twitter memakai hasil resolusi yang sama. Canonical, hreflang, robots, aturan paginasi/filter Insights, 404 dan metadata artikel tidak disentuh.
- [x] Semua konsumen pada inventaris F01 diganti (lihat [handoff F01](../01-kontrak/handoff.md)). URL dibentuk dengan encoder (`buildWhatsappHref`, `buildMailtoHref`). Pesan konteks layanan/paket, atribut `data-cta-*` untuk analytics dan perilaku consent tetap. Komponen klien hanya menerima email, tampilan WhatsApp dan label/href CTA locale aktif.
- [x] Setelah commit, Command Center memanggil `/api/revalidate` untuk 13 path × 2 locale + `/llms.txt` dengan `layout: true`. Gagal → versi tersimpan berstatus `failed` + pesan, tombol Retry sync. DB gagal → pakai snapshot terakhir yang berhasil dibaca (`lastGood`), jika belum ada pakai baseline dan catat error; data kosong → baseline.
- [x] **Bukti penerimaan:** di bawah.

## Catatan verifikasi

| Uji | Hasil |
|---|---|
| Draft tersimpan, situs publik | `curl /`: title, CTA header `/contact`, 5 link `wa.me/6289675293838` tidak berubah |
| Publish (title EN home, WhatsApp, CTA header → WhatsApp) tanpa redeploy | `/`, `/id`, `/contact`, `/id/contact`, `/about`, `/services/strategy`: semua link WhatsApp memakai nomor baru (7–9 per halaman), CTA header `https://wa.me/6281234567890?text=…`, JSON-LD `telephone`, `llms.txt`; title/OG/Twitter EN home baru, `/id` tetap default ID |
| Escape | Title berisi `"` dan `<b>` tampil sebagai `&quot;`/`&lt;b&gt;` di `<title>` dan meta (e2e) |
| Instagram nonaktif | `sameAs` hilang dari JSON-LD, baris Instagram hilang dari `llms.txt`, kartu kontak dan link footer tidak dirender |
| Callback gagal | Server web dimatikan → publish v2 tetap commit, `syncStatus: failed`; replay `operationId` sama → `replayed: true`, tetap 2 versi; server hidup lagi → Retry sync → "The public site is up to date." |
| Restore default | Versi 3 `kind: restore`, `synced`; title, href `/contact`, nomor lama dan `sameAs` kembali sama dengan HTML sebelum publish |
| Artikel/filter | Title `/insights` tetap dari builder lama (e2e); suite e2e artikel dan SEO lama tetap lulus |
| Build produksi + e2e | 28/28 lulus tiga kali berturut-turut (lihat F05) |

Tidak diuji secara terpisah: "callback lama selesai belakangan". Secara desain aman: revalidasi hanya menandai path basi, render berikutnya selalu membaca pointer terbit terbaru, jadi callback yang terlambat tidak bisa memulihkan nilai lama.
