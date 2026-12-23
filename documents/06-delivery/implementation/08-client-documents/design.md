# Proposal dan PDF klien: rancangan

Status: disetujui pemilik pada 24 Desember 2026.

## Tujuan

Proposal bisa ditulis sesuai pekerjaan yang benar-benar ditawarkan, tidak terikat enam Unit. PDF yang diterima klien terlihat sebagai dokumen colonyhub, tidak lagi putih polos.

**Permintaan pemilik:** pilihan bahasa Indonesia atau Inggris, satu bahasa per proposal, tanpa terjemahan otomatis; heading scope bebas dengan Unit opsional; PDF proposal dan invoice mengikuti desain web, arah 1 (sampul dan kop navy).

**Bukan bagian ini:** proposal dua bahasa sekaligus, terjemahan otomatis, perubahan tampilan halaman review klien selain heading baru, perubahan perhitungan harga atau pajak.

## Pendekatan yang dipertimbangkan

| Pilihan | Untung dan rugi | Hasil |
|---|---|---|
| 1. Sampul navy untuk proposal, kop navy untuk invoice | Paling dekat dengan hero web; satu halaman tambahan dan lebih banyak tinta | **Dipilih pemilik** |
| 2. Kop navy untuk semua | Lebih ringkas; proposal kurang berkesan | Tidak dipilih |
| 3. Terang dengan aksen warna | Hemat tinta; terlalu dekat dengan tampilan lama | Tidak dipilih |

Scope memakai heading berisi baris, bukan satu kotak teks bebas, karena tiap baris menjadi pekerjaan di proyek setelah disetujui.

## 1. Bahasa

- Pilihan Indonesia atau Inggris berada di bagian atas editor dan di form proposal baru.
- Mengganti bahasa hanya mengubah label bawaan, tanggal, dan teks tetap. Isi yang sudah ada tidak diubah, termasuk teks bawaan Unit yang sudah dimasukkan.

## 2. Scope

- Scope terdiri dari heading. Tiap heading punya judul bebas, Unit opsional, dan baris pekerjaan. Heading dan baris bisa ditambah, dihapus, dan diurutkan.
- Proposal baru mulai dengan scope kosong. Tombol "Isi dari Unit colonyhub" menambahkan heading, baris, dan pengecualian bawaan dari Unit yang dipilih, dalam bahasa proposal. Semuanya bisa diubah.
- Klien melihat judul heading. Nama Unit tidak ditampilkan kecuali dipakai sebagai judul.
- Sebelum dikirim, tiap heading harus punya judul dan minimal satu baris.
- Baris harga jasa juga boleh tanpa Unit, di proposal dan di invoice.

Dampak setelah disetujui:

- Tiap baris tetap menjadi pekerjaan proyek. Kalau heading punya Unit, pekerjaannya ikut Unit itu. Kalau tidak, pekerjaannya tanpa Unit.
- Proyek boleh tanpa Unit. Laporan pemasukan per Unit mendapat kelompok "No unit", sehingga jumlahnya tetap sama dengan total pemasukan.
- Proposal lama, terkirim maupun draft, tetap terbaca. Heading-nya adalah nama Unit. Isi versi yang sudah dikirim tidak berubah.

## 3. PDF

- **Sampul proposal:** satu halaman A4 navy penuh dengan gradasi Colony Glow, pola titik halus seperti hero web, logo C, judul besar (Sora), nama klien, nomor, versi, tanggal, dan masa berlaku.
- **Halaman isi proposal:** latar terang, label kecil JetBrains Mono, heading Sora, total biaya di kotak navy beraksen lime, tabel dengan kepala berwarna Mist.
- **Invoice dan laporan bulanan:** tanpa sampul. Kop navy selebar halaman di atas halaman pertama. Invoice memakai kotak total navy yang sama, dan rekening pembayaran dibuat menonjol.
- Tanda "dibatalkan", "diganti", "ditolak", "kedaluwarsa", "draft", dan "lunas" tetap ada. Di proposal, tandanya tampil di sampul dan di halaman isi pertama.
- Hanya memakai token warna, font, dan sudut yang sudah disetujui. Kontras teks minimal 4,5:1. Tidak ada teks putih di atas lime.
- Warna latar dipaksa ikut tercetak. Kalau browser tetap membuangnya, teks harus masih terbaca.

## 4. Database

Satu migrasi kecil yang hanya melonggarkan aturan dan tidak mengubah data:

- `project_deliverables.unit` boleh kosong.
- Baris invoice jenis jasa boleh tanpa Unit.

Diterapkan ke produksi sebelum deploy, dengan izin pemilik pada saat itu.

## 5. Selesai kalau

- Proposal dengan heading bebas tanpa Unit bisa dibuat, dikirim, disetujui klien, menjadi proyek, dan ditagih.
- Proposal lama dicetak dan dibuka dengan isi yang sama.
- PDF proposal, invoice, dan laporan diperiksa dalam dua bahasa, untuk isi pendek dan isi yang melewati beberapa halaman.
- Tes otomatis lolos, dan pemilik sudah melihat contoh PDF sebelum deploy.

## Diserahkan ke pembangun

Bentuk penyimpanan heading di isi proposal, cara mengurutkan baris di editor, ukuran dan jarak persis di PDF.
