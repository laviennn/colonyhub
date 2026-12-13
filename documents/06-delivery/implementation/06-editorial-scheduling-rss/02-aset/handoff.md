# Handoff 2 — Produksi aset ilustrasi

Status: **PASS · DISERAHKAN**, 14 Desember 2026. [Checkpoint](checkpoint.md) · [Rencana](../implementation-plan.md)

## Persetujuan crop & hak pakai

- **Persetujuan crop per master (4:3 homepage · 16:9 kartu/detail · 1.91:1 sosial/RSS · 160px grayscale):**
  - `notes-from-work:v1` (focal `50% 48%`): wajah, kedua tangan, lembar proof, dan lipatan sudut Signal Lime utuh pada ketiga rasio; siluet punggung diagonal terbaca jelas di grayscale 160px.
  - `ai:v1` (focal `50% 46%`): kepala (alis terangkat), kedua tangan, dan kedua lembar perbandingan utuh pada ketiga rasio; dua bingkai sejajar terbaca jelas di grayscale 160px.
  - `insights-default:v1` (focal `50% 48%`): profil samping, pensil di telinga, buku sketsa terbuka, jari penjaga halaman, dan pita lime utuh pada ketiga rasio; bentuk buku terbuka terbaca jelas di grayscale 160px.
- **Hak pakai:** karya orisinal in-house (`colonyhub Creative Unit`), milik penuh colonyhub tanpa aset stok pihak ketiga.
- **Aturan menambah rubrik / memperbarui master:** buat SVG berlayer di `apps/web/public/images/insights/series/<key>/v1/source.svg`, ekspor 3 turunan WebP/JPEG (≤60/150/250 KB), daftarkan di `manifest.json` dan `packages/content/src/editorial-series.ts`. Jangan menimpa berkas `v1`; gunakan direktori `v2/` agar snapshot terjadwal tetap immutable.

| Catatan untuk penerima | Hasil aktual |
|---|---|
| Pemilik, tanggal, penerima dan revisi | Antigravity · 14-12-2026 · Fase 04 & 05 · branch `feat/public-site-settings` |
| File, aset, kontrak atau keputusan yang diserahkan | `apps/web/public/images/insights/series/character-sheet.svg`, `manifest.json`, 3 `source.svg`, dan 9 ekspor (`card-640x360.webp`, `hero-1280x720.webp`, `social-1200x630.jpg`) |
| Bukti review atau pengujian beserta cara mengulang | Contact sheet visual (`16:9`, `4:3`, `1.91:1`, `160px` grayscale) + E2E render 375/768/1440 px (`allLoaded=true`, `overflow<=1`, `missingAlt=0`) |
| Penyimpangan dari brief dan risiko tersisa | Ilustrator manusia tetap dapat mengganti `source.svg` menjadi versi `v2` di masa depan tanpa mengubah kontrak atau merusak snapshot `v1` |
| Status checkpoint, blocker dan tindakan pertama penerima | **PASS** · Tidak ada blocker · Siap dipakai di Fase 04 (web & RSS) |
