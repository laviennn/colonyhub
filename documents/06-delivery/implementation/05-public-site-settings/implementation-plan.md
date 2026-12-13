# Implementation plan — pengaturan situs publik

**Status:** Difinalisasi dan diuji penuh secara lokal, 13 Desember 2026 (branch `feat/public-site-settings`). F01–F04 PASS; F05 LOKAL PASS (termasuk penutupan A07, A09 operational alerting, dan aksesibilitas editor; 30/30 E2E lulus). Staging dan produksi menunggu otorisasi rilis. Keputusan atas celah rencana: [decision log 2026-12-12](../../decision-log.md).

**Tujuan:** Tim dapat mengubah SEO, tombol konsultasi, kontak WhatsApp/email dan tautan sosial dari Colony Command Center. Perubahan terbit berlaku di situs bilingual tanpa redeploy.

**Arsitektur usulan:** Command Center menulis draft dan versi terbit melalui repository bersama. Next.js membaca versi terbit di server. Nilai yang sudah disetujui dalam kode menjadi default saat override kosong. Stack mengikuti repo: Next.js App Router, TypeScript, PostgreSQL/Drizzle, adapter lokal, Vitest dan Playwright.

**Acuan:** [SEO](../../../05-engineering/SEO.md), [pedoman teknis dan RBAC](../../../05-engineering/technical-guidelines.md), [decision log](../../decision-log.md), [baseline UI](../../../04-design/ui-ux-baseline.md). Untuk pengerjaan setelah ditugaskan, gunakan skill executing-plans dan ikuti AGENTS.md untuk commit serta deploy.

## Batas fitur dan keputusan rancangan untuk review

| Pengaturan | Cakupan dan perilaku |
|---|---|
| SEO | 13 halaman per locale: homepage, Services, enam detail layanan, Approach, About, Insights, Contact, Privacy. Title dan description dapat dioverride per EN/ID. OG dan Twitter mewarisi nilai efektif; sediakan override judul/deskripsi berbagi per locale. Pertahankan gambar berbagi yang sudah ada. Preview menampilkan hasil akhir termasuk brand title template. Metadata artikel tetap berasal dari record artikel. |
| Identitas SEO teknis | Origin, slug, canonical, hreflang, robots, sitemap dan tipe JSON-LD tetap dibentuk sistem mengikuti SEO.md. Sinkronkan profil resmi pada Organization.sameAs dan llms.txt. |
| CTA | Slot berdasarkan penempatan yang sudah ada. Label dan pesan awal terlokalisasi; pilihan tujuan berupa halaman kontak lokal, WhatsApp resmi atau email resmi. Pertahankan CTA konteks layanan dan paket. Preview menampilkan href akhir. |
| Kontak | Satu nomor internasional dan satu alamat email untuk seluruh situs. Normalisasi nomor ke digit internasional, maksimal 15 digit, tanpa ekstensi; validasi format email dan tolak karakter kontrol. Bangun wa.me dan mailto di aplikasi. Reset mengembalikan default resmi. |
| Sosial | Mulai dengan Instagram yang sudah tampil. Admin dapat mengganti profil atau menonaktifkan tombolnya; nonaktif juga menghapus profil dari sameAs/llms.txt. Skema platform bertipe memungkinkan penambahan platform melalui perubahan registry. Perluas daftar platform hanya jika disepakati. |
| Validasi teks | Plain text tertrim, larang karakter kontrol. Usulan batas teknis title 120, deskripsi 320, label 80, pesan 1000 karakter; beri peringatan editorial jika title melampaui pedoman repo 60 karakter. Render melalui API Metadata/React dan serializer JSON-LD yang ada. |
| Publikasi | Usulan satu draft bersama dengan revisi optimistis, izin edit/publish terpisah, preview nilai efektif, diff, restore dan audit. Superadmin mengatur pemberian hak. Hanya snapshot terbit dibaca situs publik. |
| Baseline | Pertahankan token, layout, motion, bahasa default EN dan pasangan ID. Uji teks panjang pada mobile; default awal harus setara dengan versi saat migrasi. |

## Urutan dan bukti serah terima

- **Kontrak dan nilai bawaan.** [Checkpoint](./01-kontrak/checkpoint.md) · [Handoff](./01-kontrak/handoff.md)
- **Penyimpanan dan versi.** [Checkpoint](./02-storage/checkpoint.md) · [Handoff](./02-storage/handoff.md)
- **Menu admin, API dan alur editorial.** [Checkpoint](./03-admin/checkpoint.md) · [Handoff](./03-admin/handoff.md)
- **Metadata, CTA, kontak dan konsistensi cache.** [Checkpoint](./04-web/checkpoint.md) · [Handoff](./04-web/handoff.md)
- **QA, penerapan dan pemulihan.** [Checkpoint](./05-release/checkpoint.md) · [Handoff](./05-release/handoff.md)

Setiap fase mengikuti urutan di atas. Pelaksana mengisi checkpoint dengan hasil aktual dan memperbarui handoff saat berpindah pelaksana, termasuk jika fase terblokir. Untuk perubahan perilaku, tulis tes regresi dan rekam kegagalan awal sebelum mengubah kode, lalu ulangi tes yang sama. Fase berikutnya dapat memakai kontrak setelah bukti fase pendahulu diperiksa.

## Kontrol dan bukti OWASP Top 10:2025

| Risiko | Tugas dan bukti yang harus direkam |
|---|---|
| A01 Broken Access Control | F03: verifikasi izin di server pada baca/draft/publish/restore/retry; uji akses langsung, lintas origin, sesi kosong dan role tanpa grant. |
| A02 Security Misconfiguration | F04–05: URL callback dari konfigurasi tepercaya; pastikan kedua sisi menolak secret kosong/default dev di produksi. Periksa env terpisah untuk staging. |
| A03 Software Supply Chain Failures | F01–05: gunakan dependensi repo, periksa diff lockfile, asal paket dan laporan audit dependensi jika berubah. Catat temuan dan keputusan risiko saat release. |
| A04 Cryptographic Failures | F03–05: gunakan sesi server repo, cookie aman dan HTTPS produksi, simpan secret callback hanya di env server. Periksa log dan bundle klien untuk kebocoran. |
| A05 Injection | F01/04: schema strict dan query terparameterisasi, DOM/JSON-LD di-escape; uji tanda kutip, markup dan skema tautan tak diizinkan. Sosial hanya HTTPS, hostname resmi persis, path profil valid tanpa kredensial, query, fragment atau port khusus. |
| A06 Insecure Design | F01/03: gambarkan alur admin → DB → situs, risiko pengalihan lead, pemisahan izin, diff tujuan dan rollback. Uji publish dengan akun berhak edit saja. |
| A07 Authentication Failures | F03: sesi kedaluwarsa/dicabut ditolak pada mutasi; buktikan akun dev tidak menjadi jalan masuk produksi. |
| A08 Software or Data Integrity Failures | F02/04: snapshot tervalidasi, transaksi, versi optimistis, audit dan retry idempoten. Uji publish bersamaan dan replay operasi lama. |
| A09 Security Logging and Alerting Failures | F02/05: catat ID aktor, aksi, field, versi, hasil dan correlation ID; akses riwayat dibatasi. Uji pencatatan penolakan dan notifikasi operasional saat invalidasi gagal berulang. Simpan bukti penerimaan alert tanpa session token atau secret. |
| A10 Mishandling of Exceptional Conditions | F02–05: uji JSON tidak valid, DB timeout dan webhook gagal; respons publik aman, tidak ada commit parsial, retry tersedia. Catat versi efektif dan status sinkronisasi. |

Rujukan kategori: [OWASP Top 10:2025](https://top10.owasp.org/2025/). Saat eksekusi, kaitkan tiap baris dengan tes atau bukti operasional di checkpoint F05.

## Fokus review lintas fase

1. Store lama dan field kosong memakai baseline locale yang benar (F01–02).
2. Dua tab menyimpan atau menerbitkan bersamaan menghasilkan konflik yang dapat dipulihkan (F02–03).
3. SEO halaman dalam dan SEO artikel mempertahankan sumbernya masing-masing (F04).
4. Perubahan satu nomor menyentuh setiap tautan WhatsApp, termasuk pesan berkonteks (F04).
5. Publish tersimpan ketika callback gagal; retry dan rollback memulihkan konsistensi (F04–05).
