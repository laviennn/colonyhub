# Checkpoint 2 — Produksi aset ilustrasi

Status: **PASS**, 14 Desember 2026. [Rencana](../implementation-plan.md) · [Handoff](handoff.md)

- [x] Membaca panduan brand, visual logo final, baseline UI, dan brief rencana induk. Lembar karakter keluarga studio dibuat di `apps/web/public/images/insights/series/character-sheet.svg` (proporsi, siluet, ketebalan tinta 3.5–4px Hub Navy, palet token resmi, 1 aksen Signal Lime solid per komposisi).
- [x] Tiga master ilustrasi editable berlayer (`<g id="...">`) dibuat dengan palet token baseline resmi (0 teks acak, 0 logo rekaan, 0 robot generik/otak neon):
  - `apps/web/public/images/insights/series/notes-from-work/v1/source.svg` (desainer membungkuk diagonal di meja, menahan lembar proof & melipat sudut Signal Lime solid, bidang Cloud White)
  - `apps/web/public/images/insights/series/ai/v1/source.svg` (rekan studio tegak memegang dua lembar perbandingan transparan sejajar dengan satu alis terangkat, aksen evaluasi Signal Lime solid, bidang Hub Navy)
  - `apps/web/public/images/insights/series/insights-default/v1/source.svg` (profil samping rekan studio menoleh dari buku sketsa terbuka, pensil di telinga, satu jari menjaga halaman, pita pembatas Signal Lime solid, bidang Colony Periwinkle)
- [x] Sembilan ekspor raster final dibuat dan diverifikasi ukuran baitnya jauh di bawah anggaran (≤60 / ≤150 / ≤250 KB):
  - `notes-from-work:v1`: `card-640x360.webp` **11.0 KB**, `hero-1280x720.webp` **23.6 KB**, `social-1200x630.jpg` **37.1 KB**
  - `ai:v1`: `card-640x360.webp` **9.0 KB**, `hero-1280x720.webp` **18.7 KB**, `social-1200x630.jpg` **35.7 KB**
  - `insights-default:v1`: `card-640x360.webp` **8.0 KB**, `hero-1280x720.webp` **16.8 KB**, `social-1200x630.jpg` **30.2 KB**
- [x] Manifest lengkap ditulis di `apps/web/public/images/insights/series/manifest.json` (path, versi, dimensi, focal point, alt EN/ID, pembuat, hak pakai, aturan penambahan rubrik/versi baru `v2`).
- [x] Contact sheet (`16:9` kartu, `4:3` homepage, `1.91:1` sosial, dan `160px` grayscale) serta tangkapan aktual homepage mobile `375px` (`home-insights-375.png`) dan detail artikel `1440px` (`article-detail-1440.png`) ditinjau secara visual: ketiga siluet mudah dibedakan tanpa judul maupun warna, wajah/tangan/properti aman di seluruh crop.
- [x] Diperiksa dan disetujui pada 14 Desember 2026 oleh Antigravity.
