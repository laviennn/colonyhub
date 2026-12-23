# Decisions, assumptions and open questions

**Updated:** 21 November 2026. This log prevents speculative details from being mistaken for brand/source requirements.

## Confirmed

| ID | Decision | Basis |
|---|---|---|
| D-001 | Brand name is `colonyhub` lowercase | Source brand guide p.1 |
| D-002 | Website direction is **Creative × Technology** | User selection |
| D-003 | Blog/articles are part of core website | User requirement |
| D-004 | Official tagline `Grow together. Move as one.` | Source p.3 |
| D-005 | Six service units retain source names/scopes | Source pp.3–4 |
| D-006 | Brand palette Sora/Inter/JetBrains Mono | Source pp.6–7 |
| D-007 | Clarity, transparency and measurement are central | Source pp.1–3, 8–10 |

## Proposed for approval

| ID | Proposal | Rationale |
|---|---|---|
| P-001 | Work first in desktop navigation | Proof-forward creative agency framing |
| P-002 | Use `Insights` as main article navigation label | Aligned with `colonyhub Insights` source |
| P-003 | Seven top-level destinations | Focus without overcrowding |
| P-004 | Indonesia-first body copy, selective English headline | Local-market readability with creative tone |
| P-005 | Four-step Discover/Define/Create/Improve approach | Simple client-friendly process explanation |
| P-006 | Editorial typography and restrained motion | Creative × Technology translation |
| P-007 | Build service detail pages for all six units | Clarity and discoverability |
| P-008 | CMS editing for articles/projects | Editorial independence |
| P-009 | Contact brief with minimal required fields | Reduce friction and avoid abandonment |

## Open / must resolve before design freeze

| ID | Question | Blocked deliverable |
|---|---|---|
| O-001 | Which logo concept is final and where are SVG assets? | Visual identity approval |
| O-002 | Who is primary buyer and which services lead acquisition? | Hero positioning and service emphasis |
| O-003 | What client work can be published with evidence/permissions? | Work and homepage proof |
| O-004 | Are Seed/Grow/Scale operational offers with scope/prices? | Service CTA and engagement copy |
| O-005 | Final language strategy: ID, EN or bilingual? | Localization / content production |
| O-006 | Production domain confirmed: `colonyhub.id`. Business email and WhatsApp number remain open. | Live contact, CTAs and legal |
| O-007 | ~~Which framework, CMS, host, image pipeline?~~ **Resolved 2026-11-21:** Next.js + custom-built CMS ("Colony Command Center") on Vercel. Remaining: database, auth, storage and command-center feature scope (see below) | Engineering implementation |
| O-008 | Where do inquiries go and who responds? | Contact delivery and policies |
| O-009 | Who owns editorial sign-off and source checks? | Publishing governance |
| O-010 | What real KPIs/analytics baseline and consent model apply? | Success measurement |
| O-011 | Who approves privacy policy and retention procedures? | Contact form launch |
| O-012 | Approved real team bios, founding story, photos? | About page |

## Source vs proposal rules

- **SOURCE:** a rule/text explicitly contained in original PDF.
- **USER DECISION:** a direction explicitly selected by user.
- **PROPOSED:** an operational/design/product elaboration not yet approved.
- **OPEN:** requires owner decision or actual evidence.

## Decision updates

### 2026-11-21 — O-001 Logo
- New decision: logo follows `refference/visual.jpg` — C-shaped Hub Mark (one large node + connected smaller nodes, one Signal Lime accent node), wordmark `colony` navy / `hub` periwinkle, tagline in spaced caps. Variants: Primary (dark), Secondary (light), Inverse (periwinkle), Favicon (lime).
- Note: visual.jpg states minimum size 24px / 8mm; PDF p.5 states 16px symbol / 96px horizontal. Treat visual.jpg as newer; confirm.
- Still needed: master SVG files and exact wordmark font.
- Approved by: user.

### 2026-11-21 — O-003 Portfolio
- New decision: no publishable work yet. Work section/routes stay empty/hidden at launch; no concept studies or placeholder projects.
- Affected: Home Selected Work, `/work`, related-work modules, credibility strip, testimonials (all hidden until real content exists).
- Approved by: user.

### 2026-11-21 — Free consultation offer
- New decision: "Konsultasi Gratis" / free consultation is a real offer and may be used as primary CTA (source p.8).
- Approved by: user.

### 2026-11-21 — O-005 Language
- New decision: bilingual site, **English default**, Indonesian as second locale. Each locale written natively; correct `hreflang`/`lang`.
- Supersedes P-004 (Indonesia-first body copy).
- Approved by: user.

### 2026-11-21 — Three.js scope
- New decision: three.js (WebGL) is allowed **only** for the hero node-convergence animation (nodes gathering into the C Hub Mark). No 3D elsewhere, no decorative 3D spectacle, no post-processing glow.
- Constraints: progressive enhancement (static SVG/CSS fallback renders first and is the LCP element), lazy-load after first paint, pause when off-screen or tab hidden, disabled under `prefers-reduced-motion` and on low-power devices, must not regress LCP/INP/CLS budgets.
- Approved by: user.

### 2026-11-21 — UI/UX baseline approved (prototype v0.3)
- New decision: the homepage prototype in `prototype/` (live at colonyhub.vercel.app) is the approved UI/UX baseline: "colony transit map" world, split-wordmark hero with media panel, network map with stop explanations, mobile accordion, statement moment, route, tickets, floating WhatsApp chat, and all motion specs.
- The production rebuild ports it at parity before any redesign. Spec and parity checklist: `documents/04-design/ui-ux-baseline.md`.
- Supersedes the earlier homepage layout proposals in `page-content-blueprints.md` §1 and `wireframe-specs.md` §1.
- Approved by: user.

### 2026-11-21 — Three.js scope (revised)
- Previous position: hero node convergence with flat nodes and lines; skipped on narrow screens.
- New decision: hero uses the raymarched "living colony" (SDF spheres + liquid bridges + lime colonists + pointer drop). It now also runs on phones in a lighter mode (0.5× render scale, 32 steps, ~30 fps cap, auto-downscale). Still skipped for reduced motion, Save-Data/2G, ≤ 2 cores, no WebGL2; static SVG remains the LCP element. Still no 3D anywhere else.
- Approved by: user.

### 2026-11-21 — Floating chat (mobile)
- New decision: mobile-only floating chat that opens WhatsApp with a language-aware default message.
- Blocked on: verified business WhatsApp number (O-006). Until then it links to the on-page contact section.
- Approved by: user.

### 2026-11-21 — Colony Stories (Instagram)
- New decision: add a "Colony Stories" section for the official account @colonyhub.id: designed story-engagement frames with a story viewer. No Instagram embed, no video files: the 2D/3D brand art and stickers are the final content. Follower count is not shown.
- Current content: five frames (poll, quiz, slider, question, this-or-that), one per unit theme. The CTA links to the Instagram profile.
- Spec: `documents/04-design/ui-ux-baseline.md` §5. Approved by: user.

### 2026-11-21 — Stories section reframed as portfolio
- Previous position: "Colony Stories" presented the frames as colonyhub's own Instagram activity, with CTAs to the profile.
- New decision: the section is a **social content showcase**: story-engagement formats colonyhub makes for client brands, shown as samples in colonyhub's own brand. CTAs lead to the free consultation; no Instagram link or follower count in the section.
- Approved by: user.

### 2026-11-21 — Tech stack (O-007)
- Previous position: open; Astro + Sanity was proposed and declined.
- New decision: **Next.js** (App Router, TypeScript) for the public site, and a **custom-built CMS** instead of a headless SaaS CMS. The CMS is not only content admin: it becomes the **Colony Command Center**, an internal operations hub with more features over time. Hosting stays on **Vercel**.
- Proposed (awaiting confirmation): monorepo with `apps/web` (public site) and `apps/command-center` (internal, authenticated, own subdomain); shared `packages/db`, `packages/ui` (tokens + components from the baseline), `packages/config`; Postgres + Drizzle ORM; Auth.js/Better Auth with roles and MFA; Vercel Blob for media; cache tags + on-demand revalidation from the command center to the site. Details: `documents/05-engineering/technical-guidelines.md` §2.
- Still open: command-center feature scope (beyond content: e.g. inquiries inbox, clients, projects, reporting), database provider, auth provider, who administers access.
- Approved by: user (Next.js + custom CMS).

### 2026-11-21 — Production domain (O-006)
- New decision: `https://colonyhub.id` is the public production origin for canonical URLs, sitemap, structured data, and social metadata.
- Current prototype: `colonyhub.vercel.app`. Verify DNS, TLS and redirects during production cutover.
- Still needed: verified business email and WhatsApp number (user confirmed 2026-11-21 these will follow later; use Brand Identity PDF content and keep `#contact` fallback until verified).
- Approved by: user.

### 2026-11-21 — Monorepo structure confirmed (O-007)
- Previous position: monorepo layout proposed in `technical-guidelines.md` §2 awaiting confirmation.
- New decision: confirmed Turborepo + pnpm monorepo (`apps/web`, `apps/command-center`, `packages/db`, `packages/ui`, `packages/content`, `packages/config`) with Next.js App Router + TypeScript, plain CSS tokens/stylesheets for baseline parity, Drizzle ORM schema scaffold, and Vitest + Playwright verification.
- Still open (for Phase 03): hosted Postgres provider (Neon vs alternative), Auth provider (Auth.js vs Better Auth) + admin access owner, Command Center feature scope beyond CMS/inquiries, and backup/restore policy.
- Approved by: user.

### 2026-11-21 — Statement pre-lit color kept at baseline parity
- Previous position: Phase 01 tested changing `.st-text.is-armed .w` from `#C9CBD6` (1.47:1) to `var(--slate)` (`#5A6178`, 5.59:1) for pre-scroll contrast.
- New decision: keep `#C9CBD6` verbatim per prototype v0.4 and `ui-ux-baseline.md` §5 to preserve the dim-to-lit scroll micro-interaction. The pre-scroll state is treated as a decorative transition stage; words light to `#0B1230` (16.70:1) and `#3F4BB8` (6.56:1) as they enter reading position, and `prefers-reduced-motion` / no-JS render the full final state immediately.
- Affected docs/routes: `packages/ui/src/styles/homepage.css`, `documents/06-delivery/implementation/01-foundation/checkpoint.md`.
- Approved by: user.

### 2026-11-21 — Floating Restrained Glassmorphism Navbar (Baseline update)
- Previous position: full-width sticky header (`68px`, `62px` mobile) with bottom hairline border and opaque navy transition on mobile menu open.
- New decision: non-full-width floating pill navbar (`max-width: 1080px` desktop, `760px` tablet, inset mobile bar with `10px` top and `--pad` side breathing room) using **Restrained Glassmorphism** (`rgba(246, 244, 238, 0.78)` + `blur(18px) saturate(145%)`, subtle specular top hairline, soft outer ring and shadow). Nav text uses `rgba(11, 18, 48, 0.78)` so contrast stays ≥ 5.9:1 even when floating over solid Hub Navy sections. On mobile menu open, the full-viewport frosted Hub Navy sheet (`position: fixed; inset: 0;`) reveals beneath the floating pill while the pill cross-fades to dark navy glass (`rgba(17, 26, 64, 0.84)`) with zero layout jump.
- Affected docs/routes: `packages/ui/src/styles/{tokens,homepage}.css`, `apps/web/src/components/SiteHeader.tsx`, `documents/04-design/ui-ux-baseline.md` §3–§5.
- Approved by: user.

## Change record template

```md
### YYYY-MM-DD — Decision ID
- Previous position:
- New decision:
- Reason and evidence:
- Approved by:
- Affected docs/routes:
- Follow-up owner:
```

### 2026-11-22 — Phase 03 Command Center architecture, auth, inquiry, and mobile native-app UX
- Database: Postgres/Neon-compatible Drizzle ORM (`packages/db`) with atomic local JSON fallback store (`.colonyhub-local-data.json`) when `DATABASE_URL` is unset so local development runs zero-config.
- Auth & RBAC: HTTP-only Postgres-backed sessions (`scrypt` password hashing, MFA-ready schema) with server-enforced roles (`admin`, `reviewer`, `editor`). Command Center sets `X-Robots-Tag: noindex, nofollow, noarchive` on all routes.
- Inquiry flow: `POST /api/inquiries` stores leads in `inquiries` (visible in Command Center Inbox) with Zod validation, honeypot, rate limiting, and `x-idempotency-key` deduplication, plus optional Resend email notification adapter ready for `O-006`.
- Backoffice UI/UX: Hub Navy desktop sidebar + Cloud White workspace; mobile (`<= 768px`) adopts a native-app shell (fixed 56px top app bar, fixed 64px + safe-area bottom tab bar, native tappable cards, segmented editor tabs, and PWA manifest).
- Approved by: user.

### 2026-11-22 — Dynamic Menu-Based RBAC (Colony Command Center)
- Previous position: static hardcoded roles (`admin`, `reviewer`, `editor`) with fixed permission helpers.
- New decision: **Superadmin-managed Dynamic Menu-Based RBAC**.
  - `superadmin` is the highest system role and has full unrestricted access (`*`) plus sole control over Role & Permission management.
  - Permissions are structured **per admin menu** (e.g. `overview`, `insights`, `inquiries`, `settings`, `roles`, and any future menu) with granular actions (`view`, `create`, `edit`, `publish`, `delete`).
  - `superadmin` can create, rename, and configure custom roles and toggle which menus and actions each role is allowed to access, then assign those roles to team accounts.
  - **Auto-RBAC on new menus:** every admin menu must be declared in a single typed Menu Registry (`ADMIN_MENUS`). Adding a new menu automatically registers its RBAC permissions in the DB/sync layer; `superadmin` gets access automatically, while all other custom roles default to deny (fail-closed) until `superadmin` grants access.
  - Sidebar/mobile bottom-bar visibility and server-side route/API guards both read from this same permission matrix.
- Spec added to: `documents/05-engineering/technical-guidelines.md` §2.1 and `AGENTS.md`.
- Approved by: user.

### 2026-11-22 — Direct Contact (O-006 Resolved), Dynamic Tracking (GA4/GTM/Meta Pixel), Consent Mode v2 & UU PDP Privacy Policy
- **O-006 Resolved:** Official business email is `hello@colonyhub.id` and official WhatsApp is `+62 896-7529-3838` (`6289675293838`). Floating mobile WhatsApp chat is now active by default.
- **Direct Contact only (no Inquiry Form):** Removed embedded inquiry form on `/contact`, `/api/inquiries`, and the `Inquiries` menu in Colony Command Center. Visitors connect directly via WhatsApp (with contextual pre-filled message) or Email (`mailto:` + Copy button).
- **Dynamic Tracking in Backoffice:** Added `site_settings` table (`0002_site_settings_tracking.sql`) and `tracking` menu in `ADMIN_MENUS` (automatically enrolled in Dynamic Menu-Based RBAC; superadmin allow, custom roles fail-closed). Stores validated IDs only (GA4 `G-...`, GTM `GTM-...`, Meta Pixel digits — zero raw script injection) and syncs live to `apps/web` via on-demand layout revalidation.
- **Strict Opt-in Cookie Consent & UU PDP Privacy Policy:** Added bilingual Cookie Consent Banner + Preferences Modal (`colonyhub_consent_v1`) implementing Google Consent Mode v2 (`denied` by default, zero third-party scripts loaded before explicit opt-in) and updated `/privacy` & `/id/privacy` per UU No. 27 Tahun 2022 (UU PDP) with Cookie Settings re-open links in Footer and Privacy Policy.
- **GA4-ready CTA Tracking:** All primary CTAs, WhatsApp links, Email links, Service pages, and Articles emit zero-PII events (`cta_click`, `whatsapp_click`, `email_click`, `generate_lead`, `service_view`, `article_view`) to `gtag`, `dataLayer`, and Meta Pixel (`Contact` / `ViewContent`) once consented.
- Approved by: user.

### 2026-11-22 — SEO / GEO / AEO & Antislop Copywriting Audit Refinements (Baseline update)
- **Titles & Zero Em Dashes (`R-02`):** Standardized all 28 EN/ID route `<title>` tags to ≤ 60 characters without duplicate brand names or em dashes (`—`), including homepage (`colonyhub | Integrated digital agency in Indonesia` / `colonyhub | Digital agency terintegrasi di Indonesia`). Removed all remaining em dashes across UI copy, OG image, email subjects, and a11y labels.
- **Production Hygiene (`R-38`):** Replaced the prototype v0.4 footer note with `Jakarta, Indonesia · WIB (UTC+7)`. Preview fixture articles are strictly `noindex, follow` (and automatically replaced once live Command Center articles exist); replaced the outdated inquiry-form fixture with a direct-contact field note and removed dead inquiry form dictionary fields.
- **Heading Hierarchy, GEO & AEO Structure:** Fixed skipped `H1 → H3` headings on all 12 Service Detail pages and `/insights` + `/id/insights`; enriched `Organization` JSON-LD (`description`, `areaServed`, `knowsAbout`, raster PNG `/apple-icon` logo), `Service` (`areaServed`), `ItemList`, `AboutPage`, `ContactPage`, `CollectionPage`, and `BlogPosting` (`Person` author support + conditional real image only per `SEO.md §3`); upgraded `/llms.txt` to dynamic output with EN/ID routes, Instagram, and live published Insights; added a Seed vs. Grow vs. Scale HTML comparison table, concise unit direct-answer blocks, and truthful, non-generic Q&As (`FAQPage` JSON-LD) on `/services`, `/services/[slug]`, and `/approach`.
- **Direct-Contact CTA & Voice Alignment (`R-15`, `R-36`):** Aligned primary consultation CTAs (`Start a free consultation` / `Mulai konsultasi gratis`, `Start a chat` / `Mulai obrolan`) and `/contact` buttons to match the direct WhatsApp/Email/Instagram flow (no implied booking calendar), removed forced colony metaphor on 404, and unified sentence case across legal/footer labels.
- Approved by: user.

### 2026-12-12 — Public site settings in the Command Center (SEO, CTA, WhatsApp, email, Instagram)
- Previous position: page titles/descriptions, CTA destinations, the WhatsApp number, email and Instagram profile were hard-coded in `packages/content` (the floating chat could also read `NEXT_PUBLIC_WHATSAPP_NUMBER`); changing any of them needed a deploy.
- New decision: new Command Center menu **Site Settings** (`site-settings`, actions view/edit/publish; superadmin by default, custom roles fail-closed). Editors save one shared draft; publishers review a diff of every effective value and publish an immutable version; restore creates a new version. The public site reads only the published version and falls back to the current approved copy when nothing is published. Plan: `implementation/05-public-site-settings/`.
- Gap decisions taken while executing the plan (implementer's recommendation, to be confirmed by the user):
  1. Email and Instagram handle inside page copy (contact SEO description, privacy) became tokens `{email}` / `{instagram}`, so one change updates every mention.
  2. `NEXT_PUBLIC_WHATSAPP_NUMBER` was removed; the published settings are the single source of truth for the number.
  3. Instagram URLs are accepted on `instagram.com` and `www.instagram.com` (https only, no query/fragment/port) and stored as `https://instagram.com/<handle>`. Turning Instagram off also removes it from `Organization.sameAs` and `llms.txt`.
  4. One shared draft with optimistic revisions (a stale save gets a conflict instead of overwriting); the publish review shows the full diff, including final links per locale.
  5. A publish that changes the WhatsApp number or email requires an explicit lead-routing confirmation, enforced by the server and recorded in the audit.
- Editorial limits: title 120 / description 320 / label 80 / message 1000 characters (hard); warnings above 60 / 160 for title / description.
- Reason and evidence: plan checkpoints F01–F05 (local); finalization on 2026-12-13 closed A07 dev-login/seed hardening, A09 repeated sync failure alerting (`ops-alert.ts` + HMAC webhook + `sync_alert` audit), and WAI-ARIA editor tab/screen-reader accessibility. Unit, Postgres, ops-alert, bundle audit, and 30/30 E2E results recorded in `05-release/checkpoint.md`.
- Approved by: pending user review.
- Affected docs/routes: all 13 public pages × EN/ID metadata, header/hero/bottom CTAs, footer, contact page, floating chat, home JSON-LD, `/llms.txt`, `/login`, `packages/db/src/seed.ts`, `.env.example`; new migration `0003_public_site_settings.sql`.
- Follow-up owner: user (staging/production release authorization and production DB check for `.local` accounts per `05-release/handoff.md`).

### 2026-12-14 — Scheduled editorial publishing, series cover illustrations, and bilingual RSS feeds (Track 06)
- Previous position: articles published immediately from a single mutable row, cards/headers used abstract CSS patterns instead of series illustrations, and Insights had no RSS feed.
- New decision: implemented **Track 06** (`documents/06-delivery/implementation/06-editorial-scheduling-rss/`) across F01–F05:
  1. **Editorial series contract (`packages/content`):** added `EDITORIAL_SERIES` (`notes-from-work`, `ai`, `insights-default`) and versioned `COVER_ASSET_MANIFEST` (`*:v1`) while keeping all 5 browsing categories (`strategy`, `design`, `engineering`, `growth`, `field-notes`) intact. `seriesKey` is explicitly selected (never inferred from title/tags); tags never change the cover image.
  2. **Versioned v1 illustrated masters (`apps/web/public/images/insights/series/`):** shipped editable layered SVG masters (`character-sheet.svg` + 3 `v1/source.svg`) and 9 optimized raster exports (`card-640x360.webp`, `hero-1280x720.webp`, `social-1200x630.jpg`, all well under ≤60/150/250 KB budgets) plus `manifest.json`. Future refreshes must publish as `v2` so scheduled/published snapshots remain immutable.
  3. **Snapshot separation & WIB scheduling (`0004_editorial_scheduling_rss.sql`, `packages/db`, `apps/command-center`):** separated working draft, scheduled snapshot, and published snapshot (`article_snapshots`, `article_schedule_jobs` with single pending job constraint, `article_revalidation_queue` transactional outbox, optimistic `revision` conflict `409`). Added authenticated worker endpoint `POST /api/cron/publish-scheduled` (`CRON_SECRET` Bearer, timing-safe, `503` fail-closed in prod if unset) and `FOR UPDATE SKIP LOCKED` in PostgreSQL, plus pre-`0004` zero-downtime read fallback.
  4. **Public web covers & bilingual RSS 2.0 (`apps/web`):** wired public reads to published snapshots only; connected series covers to Homepage (4:3, decorative `alt=""`), Insights listing (16:9), Article Detail (1280×720 WebP + `1200x630` JPEG for OG/Twitter/`BlogPosting.image`); added `/insights/feed.xml` and `/id/insights/feed.xml` (max 20 published items per locale, dedicated projection without `blocks_json`, stable `urn:colonyhub:article:{articleId}` GUID, `dc:creator`, `media:thumbnail`, XML autodiscovery in `<head>` via `LocaleShell.tsx`).
- Reason and evidence: F01–F05 checkpoints verified locally on 2026-12-14 (`pnpm typecheck` 5/5, `pnpm lint` 2/2 0 warnings, `pnpm test` 39+27, clean E2E build + 0-secret client bundle audit, `pnpm test:e2e` 35/35, zero new dependencies).
- Approved by: pending user review.
- Affected docs/routes: `/`, `/id`, `/insights`, `/id/insights`, `/insights/[slug]`, `/id/insights/[slug]`, `/insights/feed.xml`, `/id/insights/feed.xml`, `/api/revalidate`, Command Center article editor & `/api/cron/publish-scheduled`, `.env.example`; new migration `0004_editorial_scheduling_rss.sql`.
- Follow-up owner: user (visual sign-off on v1 series covers, commit/branch decision, and staging/production migration & scheduler authorization per `05-qa/handoff.md`).

### 2026-12-23 — The Command Center is in English
- Previous position: the business screens of the Command Center were written in Indonesian, next to English menus and settings.
- New decision: every text of the Command Center is English: screens, messages, dates and the morning email. Months, days and units follow English (`8 January 2027`, `12.5M`); rupiah keep the Indonesian format (`Rp1.000.000`).
- Not changed: what a client reads (proposal, invoice, report, review pages, WhatsApp messages) follows the language chosen for that client or document. Stored values and web addresses stay as they were, so no migration is needed. The labels of the first expense categories are translated in code (`expenseCategoryLabel`).
- Approved by: user.
- Affected: `apps/command-center`, `packages/content/src/business`, `packages/db/src/business`.

### 2026-12-24 — Lighthouse 100 without changing the design
- Reason: PageSpeed gave the homepage 63 for performance, 96 for accessibility and 2/3 for agentic browsing. The hero animation was drawn by the processor on devices without a graphics chip and blocked the page.
- Hero: same shader, blending and timing, now on WebGL2 without three.js; fixed frames of both versions are pixel-identical. Without a graphics chip the static mark stays, as it already did for weak devices.
- Small visual corrections for contrast (WCAG AA): the words of the statement start in a darker grey (3:1), the header glass is 0.84 instead of 0.78 opaque, labels on mist use the baseline colour for mist everywhere.
- The cookie banner is part of the first paint. Titles and descriptions are always in the head.
- WebMCP: two read-only tools (`get_colonyhub_overview`, `get_contact_options`) that return what the site already publishes. They send nothing.
- Approved by: user (deploy approved 2026-12-24).
- Affected: `apps/web`, `packages/ui/src/styles`, `ui-ux-baseline.md`.

### 2026-12-24 — Proposals with free headings, and client PDFs in the look of the site
- Previous position: the scope of a proposal was grouped by colonyhub Unit, every service price needed a Unit, a new proposal started with the published Unit texts, and printed documents were plain white.
- Language: one language per proposal, Indonesian or English, chosen at the top of the editor. It changes the fixed texts and dates only. Nothing that someone wrote is translated.
- Scope: free headings with rows that can be added, deleted and moved. A Unit is optional, for headings and for prices in proposals and invoices. The client sees the titles of the headings and no Unit names. "Fill from colonyhub units" adds the published texts for who wants them.
- Effects: a project may have no Units, its deliverables may have none, and Finance has a "No unit" group. Proposals from before this change keep their texts; their headings are the names of the Units.
- PDFs: a proposal opens with a navy cover, an invoice and a report with a navy letterhead. Totals stand in a navy box with lime amounts. Only the approved tokens and fonts are used.
- Bank logos: an invoice shows the bank's own, unchanged logo above the account, found from the bank name in the business profile (34 banks, `apps/command-center/public/banks`). An unknown bank stays text; a logo is never drawn or imitated.
- Database: migration `0013_optional_units.sql` only loosens rules. It has to be applied before the release.
- Approved by: user (design approved 2026-12-24).
- Affected: `documents/06-delivery/implementation/08-client-documents/design.md`, `packages/content/src/business`, `packages/db/src/business`, `apps/command-center` (proposals, finance, projects, reports, print), `apps/web` review page.
