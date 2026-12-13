# Handoff 3 — Menu admin, API dan alur editorial

Status: **DISERAHKAN**, 12 Desember 2026. [Checkpoint](checkpoint.md) · [Rencana](../implementation-plan.md)

**Masukan:** [Handoff fase sebelumnya](../02-storage/handoff.md)

| Catatan serah terima | Isi |
|---|---|
| Tanggal, pelaksana, penerima, branch/revisi | 12-12-2026 · Claude · fase 04 · `feat/public-site-settings` (belum di-commit) |
| Pemetaan menu/API ke izin | Halaman `/site-settings` dan `GET /api/site-settings`: `view`. `PATCH` (simpan draft): `edit`. `POST` `publish`, `restore`, `retry_sync`: `publish`. Superadmin memberi grant di menu Roles. |
| Kontrak API | `PATCH { patch, expectedRevision }` · `POST { action:'publish', expectedRevision, operationId, confirmLeadRouting? }` · `POST { action:'restore', versionId \| 'defaults', expectedRevision, operationId }` · `POST { action:'retry_sync' }` (hanya versi live). `operationId` 8–80 karakter `[A-Za-z0-9_-]`; klien memakai ulang ID yang sama saat retry jaringan. |
| Contoh konflik | Dua tab membaca revisi 1; tab A menyimpan; tab B menyimpan → 409 dengan snapshot terbaru, editan B tetap di formulir, pesan "reload the latest draft, then save again". |
| Batas akses restore | Restore dan restore default butuh `publish`; keduanya membuat versi baru (riwayat tidak ditimpa) dan ikut sinkron ke web. |
| Bukti | Matriks 15 kasus di checkpoint; screenshot di sesi pane browser (desktop dan 375px) |
| Kontrol keamanan diuji | A01, A06 (konfirmasi lead + pemisahan edit/publish), A07 (sesi dicabut), A09 (penolakan diaudit) |
| Risiko tersisa | Akun dev (`*@colonyhub.local`) hanya dibuat oleh seed store lokal; pastikan seed tidak dijalankan pada DB produksi (diperiksa ulang di F05) |
| Status dan tindakan pertama penerima | PASS · sambungkan web ke snapshot terbit dan revalidasi |

**Tujuan berikutnya:** [Checkpoint 4](../04-web/checkpoint.md)
