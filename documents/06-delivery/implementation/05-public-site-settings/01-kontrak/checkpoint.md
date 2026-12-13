# Checkpoint 1 — Kontrak dan nilai bawaan

Status: **PASS (lokal)**, 12 Desember 2026. [Rencana induk](../implementation-plan.md) · [Handoff fase](handoff.md)

**Prasyarat:** Ruang lingkup rencana dikonfirmasi sebelum implementasi. Lima celah rencana diputuskan memakai rekomendasi pelaksana (lihat decision log 2026-12-12).

**Lokasi kerja:** `packages/content/src/public-site-settings.ts` (baru, diekspor dari `index.ts`), `pages-content.ts` (token kontak), `seo.ts` (sameAs/email/telephone opsional).

## Langkah pelaksanaan

- [x] Inventaris konsumen dicatat di [handoff](handoff.md) sebelum migrasi, termasuk env `NEXT_PUBLIC_WHATSAPP_NUMBER` pada floating chat (dihapus).
- [x] `PUBLIC_PAGE_DEFS` (13 halaman) × `en|id`, `CTA_SLOT_DEFS` (9 slot), `SOCIAL_PLATFORM_DEFS` (Instagram). Skema Zod strict untuk override (tanpa null) dan patch (null = hapus override, field absen = tetap). `resolvePublicSettings(overrides)` murni; default dibaca dari kamus/konten yang sudah ada.
- [x] **Bukti penerimaan:** override kosong = nilai lama untuk seluruh inventaris; reset satu override ID memulihkan default ID dan EN tetap. Key/locale/slot asing, tipe salah, karakter kontrol, panjang lebih, tujuan CTA di luar daftar slot, nomor/email/URL di luar aturan ditolak. Duplikat platform tidak mungkin secara struktur (record ber-key platform).
- [x] Bukti direkam di bawah.
- [x] Handoff dilengkapi.

## Catatan verifikasi

| Item | Hasil |
|---|---|
| Tes | `packages/content/src/__tests__/public-site-settings.test.ts` (21 tes) |
| Perintah | `pnpm --filter @colonyhub/content test` |
| Red-first | Ya: run pertama gagal (`resolvePublicSettings is not a function`) sebelum modul ditulis |
| Hasil akhir | 30/30 lulus (21 kontrak + 9 lama) |
| Environment | macOS, Node 22.22.0, pnpm 10.34.9, Vitest 3; branch `feat/public-site-settings` di atas `312ec85` (belum di-commit) |
| Pemeriksa | Claude (pelaksana); review manusia belum |
