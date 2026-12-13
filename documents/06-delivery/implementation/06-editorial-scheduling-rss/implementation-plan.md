# Implementation plan — penerbitan terjadwal, sampul rubrik dan RSS Insights

Status: diimplementasikan dan diverifikasi penuh secara lokal (F01–F05 LOKAL PASS, 14 Desember 2026); staging PostgreSQL dan produksi menunggu otorisasi.

**Tujuan.** Editor menjadwalkan satu versi artikel per bahasa. Rubrik utama memilih ilustrasi khas yang sama pada setiap artikel dalam rubrik itu. Pembaca mengenalinya di homepage, Insights, halaman artikel, preview sosial dan RSS.

**Acuan.** [PRD FR-07/08/10/11](../../../02-product/PRD.md), [baseline UI](../../../04-design/ui-ux-baseline.md), [SEO](../../../05-engineering/SEO.md), [keputusan](../../decision-log.md). Stack: Next.js App Router, PostgreSQL/Drizzle, adapter lokal, Vitest dan Playwright. Pelaksana dapat mengikuti executing-plans per fase.

## Keputusan dan asumsi untuk review

- Pertahankan lima kategori browsing saat ini. Rubrik editorial menentukan sampul; tag dapat lintas rubrik. Contoh: rubrik Notes From Work, kategori Engineering, tag AI memakai sampul Notes From Work. Terjemahan dapat berbagi rubrik dan aset tanpa harus terbit bersama.
- Usulan rilis awal: dua master rubrik dan satu fallback Insights, RSS berisi ringkasan dan tautan. Gambar isi tetap spesifik artikel dengan alt sesuai bahasa; editor saat ini menerima URL gambar. Pembuatan media library merupakan lingkup terpisah.
- Usulan penjadwalan editorial: target terlihat dalam lima menit dari jam pilihan, tidak pernah lebih awal. Konfirmasi kebutuhan embargo dan kemampuan interval scheduler pada paket hosting sebelum implementasi. Jika interval hosting tidak memenuhi target, pilih pemicu terautentikasi dengan interval yang memenuhi target. Monitor waktu terlihat, termasuk jeda cache.
- Pilih publikasi snapshot oleh worker agar cron yang terulang, pembatalan dan perubahan draft dapat diaudit. Satu sumber artikel terbit untuk semua kanal; endpoint preview tetap privat. Gunakan registri menu dan izin Insights yang ada.

## Brief produksi sampul untuk ilustrator

Keluarga karakter berupa rekan studio yang dapat dikenali lewat pose, ekspresi dan benda kerja. Usulan gaya: ilustrasi editorial datar dengan siluet tegas, ruang kosong yang cukup dan satu aksen Signal Lime solid per komposisi. Gunakan token baseline, navy sebagai tinta, periwinkle/indigo untuk bidang dan Cloud White untuk ruang. Pertahankan Hub Mark resmi jika digunakan. Judul dan label rubrik dirender sebagai teks halaman agar master dapat dipakai untuk EN dan ID.

| Master | Adegan yang harus digambar | Penanda saat diperkecil |
|---|---|---|
| notes-from-work | Seorang desainer membungkuk di meja, satu tangan menahan lembar proof dan tangan lain melipat ujung kertas untuk menandai revisi. Tampilkan ekspresi fokus; batasi properti pada kertas dan pensil. | Diagonal punggung, lipatan kertas lime, bidang Cloud White. |
| ai | Rekan studio menimbang dua hasil dari instruksi yang sama. Kedua tangan memegang lembar transparan dengan pola keluaran berbeda; satu alis terangkat saat membandingkan. | Dua bingkai sejajar, siluet tegak, bidang Hub Navy. |
| insights-default | Rekan studio menoleh dari buku sketsa terbuka, pensil terselip di telinga, satu jari menjaga halaman yang sedang dibaca. | Profil samping, bentuk buku terbuka, bidang periwinkle. |

Art director memeriksa apakah tindakan terasa masuk akal bagi orang yang melakukan pekerjaan itu. Tolak hasil dengan gestur stok, jari atau alat yang cacat, teks acak, logo rekaan, robot generik, otak neon, dan dekorasi yang mengaburkan aktivitas. Setiap master harus dikenali dari siluet bahkan saat warna dihilangkan. Adegan dan karakter di atas merupakan brief awal untuk eksplorasi, belum desain final.

**Spesifikasi serah terima aset.** Satu sumber berlayer per master (Figma atau berkas ilustrasi editable yang disepakati, dengan tautan dan hak akses untuk tim). Untuk tiap master serahkan WebP 640×360 dan 1280×720 bagi kartu/detail, serta JPEG 1200×630 untuk preview sosial/RSS. Target awal masing-masing ≤60/150/250 KB; rekam hasil kompresi dan periksa wajah serta garis pada ukuran aktual. Pertahankan wajah, tangan dan properti utama dalam area aman tengah yang bertahan pada slot homepage 4:3, kartu 16:9 dan crop sosial 1.91:1. Usulan tujuan ekspor: apps/web/public/images/insights/series/<key>/v1/. Manifest mencatat path, versi, ukuran, focal point, alt EN/ID, pembuat dan hak penggunaan. Dalam kartu dengan nama rubrik dan judul yang telah dibaca screen reader, gunakan alt kosong bila ilustrasi hanya dekoratif. Master baru mendapat versi URL baru agar artikel terjadwal dapat mempertahankan gambar yang disetujui.

## Kontrak publikasi

Untuk setiap artikel dan locale, editor membaca revisi kerja, jadwal menunjuk snapshot yang disetujui, dan seluruh kanal publik membaca versi terbit. Migrasi menginisialisasi versi terbit untuk artikel yang sudah tayang dengan slug dan tanggal aslinya. Berikan setiap perintah editorial nomor revisi yang diharapkan. Perintah kedaluwarsa menghasilkan konflik dan meminta editor memuat ulang keadaan terbaru.

| Aksi | Hasil setelah commit |
|---|---|
| Jadwalkan A, kemudian simpan draft B | Jadwal tetap menunjuk A. Ketika jatuh tempo, publik melihat A dan editor tetap membuka B. Versi publik sebelumnya tersedia sepanjang menunggu jadwal. |
| Jadwalkan ulang atau batalkan | Dalam transaksi, gantikan atau batalkan jadwal aktif. Hanya satu jadwal aktif per artikel/locale. Pembatalan mempertahankan draft dan versi publik sebelumnya. |
| Publish now | Terbitkan revisi yang ditinjau dan batalkan jadwal aktif dalam satu transaksi. Pemicu lama yang datang kemudian melewati jadwal itu. |
| Archive | Cabut versi publik dan batalkan jadwal aktif dalam transaksi yang sama. Jika publikasi sudah menang dalam persaingan transaksi, admin melihat konflik dan dapat mengarsipkan keadaan terbaru. |

**Pemulihan worker.** Semua jalur mutasi mengunci baris artikel dengan urutan yang sama. Worker memilih artikel dengan jadwal jatuh tempo memakai row lock PostgreSQL dan SKIP LOCKED, lalu memeriksa ulang jadwal aktif, snapshot dan waktu server setelah memperoleh lock. Dalam transaksi pendek yang sama, perbarui versi publik, redirect slug, status job dan satu entri antrean revalidasi persisten per operasi. Kegagalan sebelum commit melepas lock serta membatalkan seluruh transaksi. Pemanggilan HTTP terjadi setelah commit; pengirim membaca antrean dan mencoba ulang hingga berhasil. Callback yang terulang menginvalidasi pembacaan versi publik terkini. Retry worker membaca status selesai.

**Kontrak feed.** Adapter feed membaca proyeksi versi terbit per locale. PostgreSQL memilih maksimal 20 baris dengan urutan publishedAt DESC, articleId DESC dan mengambil hanya kolom yang dibutuhkan. Nama tampilan penulis di snapshot menjadi dc:creator; deklarasikan xmlns:dc="http://purl.org/dc/elements/1.1/" pada elemen rss. Adapter lokal mengikuti urutan dan batas yang sama. Contoh nilai untuk fixture uji:

| Item | title | dc:creator | canonical path | GUID |
|---|---|---|---|---|
| EN | Reading a proof | Editor EN | /insights/reading-a-proof | urn:colonyhub:article:{id-en} |
| ID | Membaca lembar proof | Editor ID | /id/insights/membaca-proof | urn:colonyhub:article:{id-id} |

Gunakan ID artikel aktual, bukan ID grup terjemahan, saat membentuk GUID. Serializer membentuk link absolut dari origin produksi.

## Tahapan, checkpoint dan handoff

- **Kontrak editorial.** [Checkpoint](01-kontrak/checkpoint.md) · [Handoff](01-kontrak/handoff.md)
- **Produksi aset ilustrasi.** [Checkpoint](02-aset/checkpoint.md) · [Handoff](02-aset/handoff.md)
- **Editor, versi dan penerbitan.** [Checkpoint](03-jadwal/checkpoint.md) · [Handoff](03-jadwal/handoff.md)
- **Integrasi web dan RSS.** [Checkpoint](04-publik/checkpoint.md) · [Handoff](04-publik/handoff.md)
- **QA dan serah terima rilis.** [Checkpoint](05-qa/checkpoint.md) · [Handoff](05-qa/handoff.md)

Pengerjaan dimulai dari kontrak; produksi aset dan pengembangan jadwal dapat berjalan setelah key disepakati. Integrasi web memakai master yang sudah disetujui serta kontrak publikasi yang lulus uji. Tiap pelaksana mengisi hasil aktual, bukti dan langkah lanjutan sebelum serah terima.

## Pemeriksaan keamanan saat implementasi (OWASP Top 10:2025)

| Kategori | Bukti yang harus diserahkan di QA |
|---|---|
| A01 Kontrol akses | Tes API edit versus publish, pembatalan, preview dan penolakan akses langsung. |
| A02 Konfigurasi | Periksa isolasi environment, cache privat preview dan secret job wajib di produksi. |
| A03 Rantai pasok | Catat asal alat/aset, hak penggunaan dan review perubahan dependensi serializer/job. |
| A04 Kriptografi | Verifikasi HTTPS, penyimpanan secret server, redaksi credential dan rotasi pemicu. |
| A05 Injeksi | Uji XML escaping, render blok terstruktur serta validasi URL media dan slug. |
| A06 Desain | Uji embargo pada seluruh rute publik dan race antara pembatalan dengan worker. |
| A07 Otentikasi | Uji sesi editor dicabut dan pemicu tanpa credential valid. |
| A08 Integritas | Uji versi snapshot, asset key immutable dan deduplikasi retry. |
| A09 Logging/alert | Buktikan korelasi job, revisi dan alarm untuk overdue atau cache gagal. |
| A10 Kondisi gagal | Uji timeout DB, worker mati setelah commit, retry revalidasi serta rollback tanpa publikasi ganda. |
