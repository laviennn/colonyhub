# Handoff 2 — Penyimpanan dan versi

Status: **DISERAHKAN**, 12 Desember 2026. [Checkpoint](checkpoint.md) · [Rencana](../implementation-plan.md)

**Masukan:** [Handoff fase sebelumnya](../01-kontrak/handoff.md)

| Catatan serah terima | Isi |
|---|---|
| Tanggal, pelaksana, penerima, branch/revisi | 12-12-2026 · Claude · fase 03 · `feat/public-site-settings` (belum di-commit) |
| Perubahan aktual dan lokasi file | Migrasi `0003_public_site_settings.sql` (dua tabel baru + indeks, tidak mengubah tabel lama); `schema.ts`; bagian "public site settings" di `repository.ts` |
| Kontrak repository | `ctx = { actorId, correlationId? }`. Hasil: `{ ok: true, value, replayed? }` · `{ ok: false, reason: 'conflict', currentRevision }` · `{ ok: false, reason: 'not_found' }`. Publish menaikkan revisi draft. Restore `versionId` atau `'defaults'` membuat versi `kind=restore` dan mengosongkan perbedaan draft. Versi baru berstatus `pending` sampai `markSettingsVersionSync`. |
| Cara menguji kedua adapter | Lokal: `DATABASE_URL= pnpm --filter @colonyhub/db test`. Postgres: siapkan DB sekali pakai, terapkan `packages/db/drizzle/*.sql` berurutan, lalu set `PUBLIC_SETTINGS_TEST_DATABASE_URL`. **Jangan** arahkan ke DB nyata: suite membersihkan tabel. |
| Contoh revision conflict | Editor A dan B membaca revisi 3; A simpan → revisi 4; B simpan dengan `expectedRevision: 3` → `{ ok:false, reason:'conflict', currentRevision: 4 }` |
| Kontrol keamanan diuji | A08: CAS, row lock, operationId unik, versi immutable; A09: audit aktor/aksi/field/versi/hasil/correlation; A10: draft korup tidak menghasilkan commit parsial |
| Risiko tersisa | Audit belum punya retensi/pembersihan; migrasi produksi butuh backup lebih dulu (F05) |
| Status dan tindakan pertama penerima | PASS · bangun API `site-settings` dengan izin view/edit/publish |

**Tujuan berikutnya:** [Checkpoint 3](../03-admin/checkpoint.md)
