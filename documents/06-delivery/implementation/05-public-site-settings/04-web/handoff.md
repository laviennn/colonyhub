# Handoff 4 — Metadata, CTA, kontak dan konsistensi cache

Status: **DISERAHKAN**, 12 Desember 2026. [Checkpoint](checkpoint.md) · [Rencana](../implementation-plan.md)

**Masukan:** [Handoff fase sebelumnya](../03-admin/handoff.md)

| Catatan serah terima | Isi |
|---|---|
| Tanggal, pelaksana, penerima, branch/revisi | 12-12-2026 · Claude · fase 05 · `feat/public-site-settings` (belum di-commit) |
| Matriks konsumen | Sama dengan inventaris [F01](../01-kontrak/handoff.md), kolom "Sesudah" |
| Daftar path invalidasi | `/`, `/services`, `/services/{strategy,creative,web-development,growth,social,data-analytics}`, `/approach`, `/about`, `/insights`, `/contact`, `/privacy` dan padanan `/id/…`, `/llms.txt`; layout kedua locale. Artikel tidak diinvalidasi (hanya memakai CTA dan kontak dari layout/komponen). |
| Prosedur retry | Riwayat atau kartu status menampilkan "Public site refresh failed" → klik **Retry sync** (butuh `publish`). Jika gagal berulang: cek `PUBLIC_WEB_URL` dan `REVALIDATION_SECRET` sama di kedua app, lalu retry. Tidak perlu publish ulang. |
| Konfigurasi | Produksi menolak secret kosong atau default dev di kedua sisi (web menjawab 503, Command Center tidak mengirim). Path dibatasi regex dan 100 item. Timeout callback 8 detik. `NEXT_PUBLIC_WHATSAPP_NUMBER` dihapus dari `turbo.json`; env itu tidak lagi dibaca. |
| Kontrol keamanan diuji | A02 (secret produksi), A04 (secret hanya di env server, tidak di bundle klien), A05 (escape metadata/JSON-LD), A08/A10 (callback gagal → retry idempoten) |
| Risiko tersisa | Belum ada alert operasional otomatis saat sinkronisasi gagal berulang (status dan audit tersedia, notifikasi belum) |
| Status dan tindakan pertama penerima | PASS · jalankan rangkaian QA penuh di build produksi |

**Tujuan berikutnya:** [Checkpoint 5](../05-release/checkpoint.md)
