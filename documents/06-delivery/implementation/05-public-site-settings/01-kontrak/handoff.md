# Handoff 1 — Kontrak dan nilai bawaan

Status: **DISERAHKAN**, 12 Desember 2026. [Checkpoint](checkpoint.md) · [Rencana](../implementation-plan.md)

## Inventaris konsumen (sebelum migrasi → sesudah)

| Nilai | Konsumen sebelum | Sumber sebelum | Sesudah |
|---|---|---|---|
| title/description/OG/Twitter 13 halaman × EN/ID | `export const metadata` di 12 route + builder di `views/*PageView.tsx` | `dict`, `pages-content`, `service-details` | `generateMetadata` → `settings.seo[locale][pageKey]` |
| CTA header | `SiteHeader` | `dict.cta.short` → `/contact` | slot `header` |
| CTA kartu hero | `HeroSection` | `dict.hero.card.cta` → `/contact` | slot `hero_card` |
| CTA bawah Home/Services/Approach/About/Artikel | 5 view | `dict.cta.long`, `pages.*.ctaButton` | slot `home_bottom`, `services_bottom`, `approach_bottom`, `about_bottom`, `article_bottom` |
| Floating chat (mobile) | `FloatingChat` | env `NEXT_PUBLIC_WHATSAPP_NUMBER` atau konstanta | slot `floating_chat` (WhatsApp saja) |
| Link WhatsApp footer | `SiteFooter` | konstanta | slot `footer_whatsapp` (WhatsApp saja) |
| WhatsApp/email halaman kontak (+ konteks layanan/paket) | `ContactPageView` | konstanta | `settings.contact`, pesan konteks tetap |
| Email salin | `CopyEmailButton` | konstanta | context `PublicSettingsProvider` |
| Instagram | footer, kontak, `Organization.sameAs`, `llms.txt` | konstanta | `settings.social.instagram` (bisa nonaktif) |
| Email/handle dalam teks | deskripsi SEO kontak, privacy (10 + 2 kemunculan) | literal | token `{email}`, `{instagram}` |
| JSON-LD Organization | `HomePageView` | konstanta | `sameAs`, `email`, `telephone` dari settings |
| llms.txt | `app/llms.txt/route.ts` | konstanta | settings |

Tidak diubah: mobile menu memakai href slot header dengan label `dict.cta.long`; link navigasi "Contact"; CTA konteks layanan/paket di halaman kontak.

| Catatan serah terima | Isi |
|---|---|
| Tanggal, pelaksana, penerima, branch/revisi | 12-12-2026 · Claude · fase 02 · `feat/public-site-settings` (belum di-commit, basis `312ec85`) |
| Perubahan aktual dan lokasi file | `packages/content/src/public-site-settings.ts` (baru), `pages-content.ts`, `seo.ts`, `index.ts` |
| Kontrak untuk penerima | Simpan hanya **override** (`PublicSettingsOverrides`); validasi dengan `parseStoredOverrides`; terapkan patch dengan `applySettingsPatch` (prune cabang kosong). Penyimpanan tidak menyimpan default. Perubahan dari rencana: field sosial `{ enabled, url }`; URL Instagram dinormalisasi ke `https://instagram.com/<handle>`; email/handle dalam copy jadi token. |
| Contoh patch/reset | Set: `{"seo":{"id":{"home":{"title":"…"}}}}` · Reset: `{"seo":{"id":{"home":{"title":null}}}}` · Nonaktif IG: `{"social":{"instagram":{"enabled":false}}}` |
| Batas validasi | title 120, deskripsi 320, label 80, pesan 1000 (satu-satunya yang boleh baris baru), email 254; peringatan editorial title > 60, deskripsi > 160; WhatsApp 8–15 digit, awalan `0` → `62` |
| Bukti tes | Lihat checkpoint (`pnpm --filter @colonyhub/content test`, 30/30) |
| Kontrol keamanan diuji | A05: skema strict, karakter kontrol, skema/host/port/kredensial/query URL ditolak; `serializeJsonLd` meng-escape `</script>` |
| Risiko tersisa | Platform sosial baru butuh perubahan registry + tes |
| Status dan tindakan pertama penerima | PASS · buat namespace `public-site:v1` dan migrasi versi |

**Tujuan berikutnya:** [Checkpoint 2](../02-storage/checkpoint.md)
