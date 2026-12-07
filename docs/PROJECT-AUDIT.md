# The AI Fact, Project Audit (Phase 1, Task 01)

**Site:** https://theaifact.com/
**Repo:** https://github.com/imrafiul/theaifact (local copy `~/workspace/theaifact-site/`, 124 local commits as of 2 Dec 2026 evening)
**Audit date:** 2 December 2026, ~22:40 Asia/Dhaka
**Scope:** Read-only inspection only. No production code was changed, no database rows were modified, no build was run, no emails were sent, no paid service was activated, no secrets are printed in this report.

## Method and verification limits

- Local code inspected statically (Next.js app, data files, scripts, schema SQL, cron definitions, memory logs).
- Live site inspected with text-only page fetches of 14 public URLs (`browser.open`). Text fetch returns extracted body text, not raw HTML or HTTP status codes. Consequences:
  - `<head>` content (canonical, meta description, Open Graph, JSON-LD, GA4 script, Vercel Analytics beacon) could **not** be verified from the live site by this method; where the report states a head element exists, the evidence is the **code** (`app/layout.jsx`, `app/[reviewSlug]/page.jsx`), not a live HTML read.
  - HTTP status codes and redirects (including www vs non-www) could **not** be verified; "loads" means text was returned.
  - JavaScript-driven UI (quiz questions, stack builder interactions, admin login) could **not** be verified by text fetch; code inspection is cited instead.
  - Header navigation and footer content do not appear in extracted text and were **not** verified visually.
  - Mobile responsiveness and Core Web Vitals were **not** measured (no Lighthouse run).
- Live Supabase was **not** queried. Supabase row counts are reported only from the seeding browser task's progress reports (300 of 494 tools at 22:37 +06, 2 Dec 2026, seeding still in progress) and are explicitly **not final**.
- `npm audit` was not run; dependency vulnerabilities are **unknown**, not clean.
- The V2 artifact (`ai-tools-facts-directory-v2`) was not re-opened for this audit; artifact-vs-code gaps are reported from prior verified notes and marked where they could not be re-confirmed from code alone.

## 1. Executive summary

The AI Fact is a **small, clean, fully static site in good working order**, with a verified 494-tool catalog and real, working public features. The homepage, tool review pages, comparisons, alternatives, free-by-job pages, Best-for guides, stack builder, price-change feed and submit-a-tool form all load with expected content. Google Search Console is verified with a 1,045-page sitemap in Success state; GA4 is live.

The project is **not yet a platform**: there is no backend API, no user accounts, no email sending, no automated price monitoring, and no live admin (the admin user has not been created and Supabase seeding is still in progress). The two critical risks are both about the Supabase cutover in progress: (1) the build-time prebuild sync can overwrite the good local 494-tool file with the currently partial Supabase table, because the 50% fail-safe guard passes at 300 rows; (2) admin authorization is role-only, so any authenticated user would be a full admin, and the project's email sign-up setting has not been verified. Neither has caused damage yet, because no build has been run since seeding started and no auth user exists yet.

Data quality is high for a hand-built catalog: zero duplicate slugs or names, zero missing scalar fields, all 494 tools have a verification timestamp. The main data debts are freshness (219 tools, 44%, last checked before 1 Dec 2026), an undocumented fifth commercial-status value (`paid`, 14 tools), and the price-change history living in two places with only 12 of 71 records flattened into the `price_changes` table seed.

**Overall condition: healthy static directory, pre-platform.** Safe to continue content growth; the Supabase cutover must be finished carefully before any build, and the admin/RLS posture must be hardened before the first admin user is created.

**Issue counts:** P0: 2 · P1: 10 · P2: 12 · P3: 8 (detail in sections 8, 9, 10, 14 and the register in section 15).

## 2. Actual technology stack

| Layer | Actual |
|---|---|
| Framework | Next.js App Router 15.5.29 (installed; `^15.3.0` in `package.json`), React 19.1.0, plain JavaScript (no TypeScript, no `tsconfig`/`jsconfig`) |
| Rendering | Fully static export: `output: "export"`, `trailingSlash: true`, `images: { unoptimized: true }` (`next.config.mjs`, 7 lines) |
| Data layer | Local JSON: `data/tools.json` (1.3 MB, 494 tools), `data/meta.json` (stats + 12 price-change records). No CMS, no server database at runtime |
| Backend / API | **None.** Zero `app/api/` routes, zero route handlers, zero server actions, zero middleware (`muse` code audit, grep-verified) |
| Database | Supabase Postgres, project `theaifact`, URL `https://grtryeptmwyxidomvzzi.supabase.co`, region Singapore `ap-southeast-1`, Free plan. Used only for newsletter signups, tool submissions, admin CRUD, and the build-time sync. Tables are being seeded at audit time (see section 5) |
| Auth | Supabase Auth, email/password, client-side only |
| Client libraries | `@supabase/supabase-js ^2.120.0` (installed 2.120.0), `@vercel/analytics ^2.0.1` (installed 2.0.1). No other runtime dependencies |
| Analytics | GA4, Measurement ID `G-TSTM8FKTDH`, plain script tags in `<head>` (`app/layout.jsx` lines 25-36). Vercel Analytics `<Analytics />` in layout (`app/layout.jsx` line 151) |
| Hosting / deploy | Vercel, Hobby (free) plan. Deploys on push to `main`. Uploads to GitHub are manual via the browser web UI (no CLI git auth), delete-then-upload for changed files |
| Search / filtering | Entirely client-side (`components/DirectoryBrowser.jsx`, `"use client"`, filters the full tools array in memory) |
| Email | **None connected.** No email service, no SMTP, no Resend/SendGrid/Mailchimp code |
| AI APIs | **None in code.** No OpenAI/Anthropic/Gemini SDK, key, or endpoint call anywhere in `app/`, `components/`, `lib/`, `scripts/`. All "AI" work is done by the agent (Muse) during cron/batch runs |
| Node | `engines: node >= 18.18`; local Node v24.22.1 |
| Env vars | **None.** Zero `process.env` references in code; no `.env` file exists. Supabase URL + anon key and the GA4 ID are hardcoded literals (see section 8) |

## 3. Project architecture

```
theaifact-site/
  app/            22 page files (routes below) + layout.jsx + globals.css + sitemap.js + robots.js
  components/     11 client components (AdminDashboard, ToolCard, DirectoryBrowser,
                  NewsletterBox, QuizClient, StackBuilderClient, ComparePicker,
                  BestForGuide, WhatsNew, ShareButtons, BackToTop)
  lib/            data.js (loads tools.json/meta.json), derived.js (729 lines: computed
                  rankings, compare pairs/triples, jobs, audiences, FAQs),
                  newsletter.js (Supabase insert + localStorage fallback),
                  supabase.js (client, hardcoded publishable values)
  scripts/        sync-from-supabase.mjs (prebuild: Supabase -> tools.json)
  data/           tools.json (494, tracked/used), meta.json (tracked/used),
                  chunks/ new-tools/ slugs-chunk-*/ sync-2026-12-02/ tools-summary.json
                  (untracked, unused, see section 14)
  public/         site brand marks only (mark-green.png etc.). No vendor logos.
  out/  .next/    build artefacts, gitignored (out/ = 1,048 HTML files)
```

**Routes (22 page files):** `/` · `/<slug>-review/` (494 pages) · `/alternatives/<tool>/` (494) · `/compare/` + `/compare/<a-vs-b>/` (32) · `/free-ai-tools/` + `/free-ai-tools/<job>/` (11) · 5 `/best-free-ai-tools-for-*/` guides · `/new-tools/` · `/top-5-new-tools/` · `/price-changes/` · `/stack-builder/` · `/tool-finder/` · `/submit-a-tool/` · `/admin/` · `/sitemap.xml` + `/robots.txt` (generated by `app/sitemap.js`, `app/robots.js`).

**Request flow:** there is no server at runtime. Vercel serves prebuilt HTML. Every page is generated at build time from `data/tools.json` + `lib/derived.js` (`generateStaticParams` per tool, pair, job). All interactivity (search, quiz, stack builder, compare picker, newsletter, submissions, admin) runs in the browser against the static JSON or directly against Supabase via the anon key. The only build-time external call is `scripts/sync-from-supabase.mjs`, which fetches the `tools` table and rewrites `data/tools.json` + recomputes `data/meta.json` stats.

**Data flow for writes:** newsletter signup → `newsletter_subscribers` insert (anon) → localStorage fallback on failure; tool submission → `submissions` insert (`status: "pending"`) → localStorage fallback; admin edits → `tools` update + auto-insert into `price_changes`. Admin edits reach the live site only on the next build + deploy; **no deploy trigger exists in the repo**.

## 4. Existing feature inventory

Classification key: FF = fully functional, PF = partially functional, B = broken, M = missing, RI = requires improvement, CV = cannot be verified with current access. "Loads" = text fetch returned expected content; interactive behaviour is marked CV where text fetch cannot test it.

| Feature | Status | Evidence |
|---|---|---|
| Homepage + directory | FF | Live 2 Dec: "Verified free limits… for 494 AI tools. Every fact was checked 2026-12-02…", counts 354 / 41 / 140 displayed, "Showing 24 of 494 tools". Sections present: newsletter, directory, What's new, Top 5, compare table, Best-for, Free by job, Quiz/Stack links. Header nav + footer **not visible in text fetch (CV)** |
| Search and filtering | PF / CV | Code: client-side substring search (name/tagline/bestFor/category) + category, free-only, commercial-OK filters, 24-per-page (`DirectoryBrowser.jsx`). Filter labels visible live. Actual typing/filtering interaction **not testable by text fetch (CV)** |
| Tool profiles (review pages) | FF | Live `/chatgpt-review/`: title, Quick answer, free/paid pros-cons, commercial use, The catch, alternatives, FAQs, official-pricing link, "Facts checked 2026-12-01". All 494 generated from `tools.json` |
| Pricing + free-plan info | FF | Present and structured on every tool page (`freeShort`, `freeDetail`, `paidLabel`, `paidNum`). Data anomalies exist (section 6) but the feature works |
| Commercial-use info | FF / RI | `commStatus` + `commLabel` on every tool; 41 commercial-blocked flagged site-wide. RI: undocumented `paid` value (14 tools) and 8 cross-tab anomalies (section 6) |
| Comparisons (2-way + 3-way + picker) | FF / CV | Live `/compare/chatgpt-vs-claude/` full fact table + verdict + FAQs; `/compare/` lists 13 pairs + 19 triples = 32 pages, matching sitemap. Picker interaction CV. **Gap (unreconfirmed):** batch-8's 5 new pairs + 2 triples and 4 batch-6 triples were reported missing from code in prior notes; this audit could not re-confirm against the V2 artifact (P1, section 14) |
| Alternative recommendations | FF / RI | Live `/alternatives/chatgpt/`: Claude + Gemini with facts. RI: 9 tools have an empty `alternatives` array (section 6), so their alternatives pages are thin/empty |
| Tool Finder Quiz | PF / CV | Live `/tool-finder/` loads: title, "Answer 3 questions… hard limits" copy, 5 FAQs. **No question UI or answer options appear in extracted text**, the quiz is JS-driven; rendering and scoring could not be verified by text fetch (CV). Code: `QuizClient.jsx` (233 lines) + `scoreTool` in `lib/derived.js` with hard filters |
| $0 Stack Builder | PF / CV | Live `/stack-builder/`: "$0 only when every tool has a free plan", ready blogger stack, "Total: $0 a month", copy-as-text block. Copy-to-clipboard interaction CV. Code: `StackBuilderClient.jsx` (181 lines) |
| Price Changes | PF | Live `/price-changes/`: dated entries, all 2026-12-01 in visible text (Elicit, Deepgram, Continue, Colossyan, Cline, Jamie…). Only ~7 entries visible; feed holds **12 records in code** while `tools.json` holds **71** update entries (section 6). Feed is short/incomplete relative to the data |
| Free by Job | FF | Live `/free-ai-tools/` index lists all 11 jobs; `/free-ai-tools/writing/` loads 543 lines of real-free-plan-only cards |
| Best for You (5 guides) | FF | Live `/best-free-ai-tools-for-bloggers/`: 9 picks, all with free plans. Picks computed at build time by `rankForAudience()` over `tools.json`, so new tools are automatically eligible |
| Top 5 of the Month | FF / B (minor) | Live `/top-5-new-tools/`: H1 "Top 5 of the Month: December 2026", scoring rule (9 pts max), 5 ranked tools (Miro, Apidog, Wrike, Evernote, SIGSHIP). **Bug: browser/tab title still says "November 2026"** (confirmed in code, `app/top-5-new-tools/page.jsx` line 15). P2 |
| New by Month | FF / RI | Live `/new-tools/`: "494 tools so far", "December 2026 (89 tools)". RI: very large single page (7,159 extracted lines; whole catalog grouped by month), performance flag, section 10 |
| Newsletter | PF | Signup present in 3 places; copy states "No emails are sent yet". Code: Supabase insert with localStorage fallback, email regex + lowercase + dedupe via UNIQUE constraint. **0 subscribers** (`data/meta.json`). No email service connected, so collection works but the digest does not exist. Known unfixed UI issue: "Email address" label clipping (P3) |
| Tool submission | PF | Live `/submit-a-tool/`: "Every submission is stored as pending and fact-checked… before it can go live." Fields: name, website, category, notes. Code: insert to `submissions` (`status: "pending"`), localStorage fallback. Review flow exists only in the admin dashboard, which is not yet usable (see below) |
| Admin dashboard | CV / blocked | Code complete: 7 sections (Dashboard, Tools, Add Tool, Submissions, Newsletter, Price Changes, Site Settings), Supabase Auth email/password login, no sign-up link in UI. **Not usable yet:** admin Auth user not created; tables being seeded (300/494 at 22:37 +06). Live `/admin/` returns only "Loading admin..." via text fetch; login was not attempted. Route protection is client-side only (section 8) |
| User authentication | PF | Supabase Auth only, for admin. No public user accounts, no bookmarks, no saved stacks (all are unbuilt ideas, section 13) |
| Affiliate functionality | M | No affiliate links, disclosure, or tracking code found in the site. (The affiliate disclosure work in prior notes belongs to SoundUnify, a different site.) No monetization exists on theaifact.com |
| Analytics | PF | GA4 tag in `<head>` (`app/layout.jsx` lines 25-36), verified live in served homepage HTML on 2 Dec. Vercel Analytics `<Analytics />` added 2 Dec, but **data flow is unconfirmed** (beacon loads only if Web Analytics is enabled in the Vercel dashboard; not verified) |
| Social share | FF | Share buttons (X, Facebook, LinkedIn, WhatsApp) in footer and on tool/comparison/Top-5 pages, sharing real theaifact.com URLs (`components/ShareButtons.jsx`). No Copy-link button (by design; shell owns sharing) |
| Back-to-top | FF | Floating green button, appears after scroll (`components/BackToTop.jsx`). Presence in code; behaviour not visually verified |
| What's New | FF | `lib/derived.js` `WHATS_NEW_SLUGS` = **267 slugs, all 267 resolve** to tools in `tools.json` (verified by script in this audit). Homepage shows first 6 with "See all". Correction to prior notes: the "178 slugs" figure referred to the artifact's narrative list, not this code list; the code list is complete |

## 5. Database schema summary

Source: `~/workspace/goals/ai-tools-facts-directory/hidden_files/supabase-schema.sql` (read, not executed). **Live state note:** the schema was run in the Supabase SQL Editor on 2 Dec evening ("Success. No rows returned", 5 tables confirmed in the Table Editor per the seeding task report). Seeding of rows is still in progress (300/494 tools at 22:37 +06). Live RLS state was **not** independently verified by this audit (dashboard access was out of scope).

| Table | Columns | Key / constraints |
|---|---|---|
| `tools` | slug, name, category, vendor, website, tagline, free_detail, free_short, paid_label, paid_num (numeric), comm_status, comm_label, card_required (bool), has_free (bool), catch_text, best_for, official_url, logo_url, free_pros, free_cons, paid_pros, paid_cons, use_cases, alternatives, updates (all jsonb, default `[]`), added_at, last_checked, created_at, updated_at | PK `slug` (text); name/category NOT NULL |
| `price_changes` | id, tool_slug, change_text (NOT NULL), change_date, created_at | PK `id` (identity); `tool_slug` FK → `tools(slug)` ON DELETE SET NULL |
| `newsletter_subscribers` | id, email (NOT NULL), source, created_at | PK `id`; `email` UNIQUE |
| `submissions` | id, name (NOT NULL), url (NOT NULL), category, notes, status (NOT NULL, default `'pending'`), reason, created_at | PK `id` |
| `site_settings` | key, value, updated_at | PK `key` (text). Seeded: `ga4_measurement_id = G-TSTM8FKTDH`, `gsc_status = "verified 2026-12-02, sitemap submitted 1045 pages"` |

**Indexes:** no explicit `CREATE INDEX` statements; only PK/unique/FK constraints act as indexes. No index on `tools.category`, `tools.has_free`, or `price_changes.change_date` (the columns the admin UI filters/sorts by). P3.

**RLS (enabled on all 5 tables, per the schema file):**

| Table | anon SELECT | anon INSERT | authenticated |
|---|---|---|---|
| `tools` | yes (`using (true)`) | no | `FOR ALL` (all operations) |
| `price_changes` | yes | no | `FOR ALL` |
| `newsletter_subscribers` | **no** | yes (`with check (true)`) | SELECT + DELETE (no UPDATE policy, safe default-deny) |
| `submissions` | **no** | yes (`with check (true)`) | `FOR ALL` |
| `site_settings` | **no** | no | `FOR ALL` |

Sensitive data is correctly non-public: anon cannot SELECT subscriber emails or submissions. Public reads are limited to `tools` and `price_changes` (intended-public data). **Critical weakness:** every write policy is `auth.role() = 'authenticated'` with **no UID allowlist, no admin-role column, no per-user check**, any authenticated user is a full admin (section 8, P0).

**Relationships:** only one FK exists (`price_changes.tool_slug` → `tools.slug`, nullable, SET NULL on delete). No FK from `submissions` to `tools`; no link between `newsletter_subscribers` and anything. The schema is a flat directory store, not a relational model.

**Seed file:** `supabase-seed-tools.sql` (~1.05 MB) contains 10 `INSERT INTO public.tools` statements totalling **exactly 494 rows, 494 unique slugs, 0 missing vs `tools.json`, 0 extra** (verified by the data audit), plus 12 `price_changes` rows. Note the seed draws price changes from `meta.json` only (12), not from the 71 per-tool `updates` in `tools.json` (section 6).

## 6. Data quality findings

All numbers computed from `~/workspace/theaifact-site/data/tools.json` (1,322,431 bytes, 2 Dec 2026) unless stated. Field names in the file are camelCase (`hasFree`, `commStatus`, `officialUrl`, `lastChecked`, `addedAt`, `paidNum`, `freePros`, `updates`).

### Counts (confirmed)

- **Total tools: 494.** By category: Video & Audio 69, Developer Tools 60, Image & Design 56, Chat & Writing 52, Marketing & SEO 45, Developer APIs 39, Research 39, Meetings & Transcription 37, Productivity 34, Automation & Agents 29, Presentations 20, Translation 14. Sums to 494.
- **Free plan: 354 yes / 140 no.** Matches `data/meta.json` exactly (total 494, withFree 354, noFreeAtAll 140, commercialBlocked 41, lastChecked 2026-12-02).
- **Commercial status:** `na` 361, `yes` 45, `no` 41 (commercial-blocked), `yes-caveat` 33, **`paid` 14**. The `paid` value is undocumented (not in the expected yes/no/na/yes-caveat set): cerebras, artbreeder, cleanup-pictures, dzine, flux, getimg-ai, kittl, midjourney, openart, pixelcut, stockimg-ai, kaiber, luma, soundraw. P2.
- **Cross-tab anomalies (P2):** 4 tools with `hasFree=false` but `commStatus='yes'`, 4 with `hasFree=false` but `commStatus='no'`, 7 with `hasFree=true` but `commStatus='paid'`, a commercial-use verdict on a free plan that does not exist, or a paid-only verdict on a free tool. Needs a review pass; some may be intentional wording, none was verified.
- **Card required:** 40 tools require a card, 454 do not.
- **Active/inactive:** there is **no active/inactive flag** in the data model. "Inactive" is not a defined state; removed tools are deleted from the catalog, not flagged. Cannot be verified from data (CV).
- **Verified pricing:** every tool carries `paidLabel` + `paidNum` and an `officialUrl`, and the catalog's stated rule is verification against the official pricing page before adding. But **verification is a process claim, not a data field**: there is no per-tool "pricing verified" boolean; the only evidence is `lastChecked` + the update history. 27 tools have `paidNum == 0` with `hasFree == false` (pay-as-you-go / unpublished-price tools such as assemblyai, cerebras, cohere, deepgram, replicate, openai-api); `paidNum == 0` means "no flat monthly price", not "free". 3 tools have `paidLabel == "No paid plan"` (aider, inciteful, matecat).

### Duplicates and completeness

- **Duplicate slugs: 0. Duplicate names (case-insensitive): 0.**
- **Duplicate `officialUrl`: 3 groups** (claude.com/pricing ×2, huggingface.co/pricing ×2, devin.ai/pricing ×2), distinct tools sharing one vendor pricing page, not true duplicates. P3.
- **Missing scalar fields: 0.** All 494 have non-empty `tagline`, `freeShort`, `freeDetail`, `paidLabel`, `catchText`, `bestFor`, `vendor`, `officialUrl`, `slug`, `name`. All 25 keys present on every record. **No `website` field and no logo field exist in `tools.json` at all** (the seed SQL has `website`/`logo_url` columns, all NULL in the seed rows checked).
- **Empty arrays:** `freePros` empty on 4 tools (together-ai, midjourney, outranking, slidebean); `alternatives` empty on 9 tools (zapier, atlaso-memory-gateway, responsly-ai, arcangel, quickvoc, adlab-ai, dripraven, recpix, samva); `freeCons`/`paidPros`/`paidCons`/`useCases` empty on 0. P3.
- **Historical pricing:** **71 `updates` entries across 34 tools** (13 tools ×1, 9 ×2, 10 ×3, 1 ×4, 1 ×6), **all dated 2026-12-01**. 460 tools have an empty `updates` array. `data/meta.json` and the Supabase seed hold only **12** of those 71 (Elicit ×2, Deepgram, Continue, Colossyan ×3, Cline ×3, Jamie ×2). **Correction to prior notes:** the other 59 are **not lost**, they exist in the repo as per-tool `updates` entries in `tools.json` (71 − 12 = 59). The gap is seed coverage (12/71 = 17% flattened into `price_changes`), not data loss. P1 (fix the seed/flattening, do not re-research).
- **Verification timestamps:** `lastChecked`, 2026-12-02: 69 · 2026-12-01: 206 · 2026-11-30: 80 · 2026-11-29: 139. **219 tools (44%) were last checked before 1 Dec 2026**; only 69 were re-checked on 2 Dec. `addedAt`, Nov 2026: 405 (29th: 250, 30th: 155) · Dec 2026: 89 (1st: 20, 2nd: 69). No missing dates. P1 (freshness vs the "checked 2026-12-02" homepage claim, which is the max date, not per-tool).
- **Data-update methods:** (a) agent/artifact edits during batches and cron runs, merged into `tools.json` (one-off `data/sync-2026-12-02/merge.py`); (b) build-time `scripts/sync-from-supabase.mjs` (Supabase → local, with fail-safes, see section 7); (c) admin dashboard edits (writes to Supabase `tools` + auto `price_changes` row). No automated re-verification exists.

## 7. Existing automation workflow

| Process | Classification | Evidence |
|---|---|---|
| New-tool discovery (daily watch) | Partially automated | Cron `ai-tools-daily-new-tool-watch`, daily ~09:06 Asia/Dhaka (`crons/daily/ai-tools-daily-new-tool-watch__daily@09:06:49_user_current.md`). Sources: Product Hunt AI, TAAFT, Futurepedia, Toolify, Future Tools. Verification against official pricing pages is mandatory in the instructions; dedupe via list check; silent if nothing found; logs to `~/memory/YYYY-MM-DD.md`. The run is an **agent task, not a headless script**, and artifact→repo sync is manual. Results: 30 Nov +5, 1 Dec +20 (405→425), 2 Dec +19 (425→444). Minor inconsistency: one memory line says "+19 on 1 Dec" while the 1 Dec log and arithmetic say 20 |
| Existing-tool updates (monthly refresh) | Partially automated | Cron `ai-tools-facts-monthly-refresh`, 1st of month 10:38 (`crons/monthly/...`). Invokes artifact action `refreshFacts`. 1 Dec run: 33 tools fully rebuilt, 153 had only `lastChecked` bumped to 2026-12-01, 12 price-change records. Bumping `lastChecked` without re-verifying content is a **freshness-accuracy risk** (P2): the date implies a check that did not happen for those 153 |
| Pricing-change detection | Manual | Detected by agent re-checks of official pricing pages during refresh/batches. Only automation: admin `ToolDetail.save()` auto-inserts a `price_changes` row when an admin edits a fact field. No scraper or price monitor exists |
| Free-plan / commercial-use checks | Manual | Per-tool verification during batches/refresh; recorded as `commStatus` + `commLabel`. No automated check |
| Content generation | Manual / agent-driven | Tool entries, comparisons, Best-for guides written by the agent via artifact edits. No content-generation code in the repo |
| Publishing / deploy | Partially automated | GitHub uploads manual via browser web UI (no CLI git auth); web UI cannot overwrite, so uploads are **delete-then-upload**. Vercel auto-deploys on push. Known failure mode (2 Dec): Vercel auto-built in the delete gap after `app/layout.jsx` was deleted and failed ("no root layout"); the previous good deployment stayed live. Failed builds do not take the site down, but every sync produces failure emails and broken intermediate commits |
| Failed-job handling | Partial | Prebuild sync fail-safe: on fetch failure, HTTP error, zero rows, or rows < 50% of local count, keeps local `tools.json` and continues with a warning. Daily-watch instructions: if the list cannot be read, add nothing and report. Cron files define timeouts (7200 s) but **no retry, alerting, or dead-letter handling** is documented. The monthly cron file contains no failure handling |
| AI API usage | None | No AI API is called by the site or any cron script (section 2) |
| Scheduled tasks | 2 crons | Exactly 2 cron definitions exist in the workspace, both under `~/workspace/goals/ai-tools-facts-directory/crons/`. Live scheduler state could not be confirmed from files alone |

## 8. Security findings

- **P0, Admin authorization is role-only, not identity-based.** Every RLS write policy is `auth.role() = 'authenticated'` with no UID allowlist, no admin-role column, no `auth.uid()` check (`supabase-schema.sql`). `components/AdminDashboard.jsx` gates the UI only on session presence (`getSession()` / `onAuthStateChange`); login is `signInWithPassword`. **Any authenticated user would get full write access to all 5 tables**, including deleting newsletter subscribers and editing site settings. The Supabase project-level email sign-up setting is the single control preventing self-registration → instant admin, and it **has not been verified** (dashboard access was out of scope). **Mitigating fact:** no admin Auth user exists yet (creation is still pending), so the risk is latent until the first user is created. **Action before creating the admin user:** verify email sign-up is disabled in the Supabase dashboard, then add a UID allowlist to the RLS policies.
- **P0, Prebuild sync can overwrite the good local catalog with partial Supabase data.** `scripts/sync-from-supabase.mjs` rewrites `data/tools.json` from the live `tools` table on every build. Its fail-safe keeps local data only if the fetch fails, returns zero rows, or returns **under 50%** of the local count. The live table is currently partially seeded (**300/494 at 22:37 +06, 2 Dec 2026**), 300 passes the 247-row guard, so a build right now would silently replace 494 verified tools with 300. In addition, `mapRow()` drops the `website` and `logo_url` columns, so any future values there would be lost from `tools.json` on the next build. **Action: do not run any build or deploy until the seed is verified at exactly 494 rows; then raise the guard (e.g. require ≥ 95% of local count) and map the dropped columns.**
- **P1, No rate limiting or CAPTCHA anywhere.** Grep for `rate limit / throttle / 429 / captcha / recaptcha / honeypot` across `app/`, `components/`, `lib/`, `scripts/` returned zero matches. Both anon-INSERT endpoints (newsletter signup, tool submission) and the admin login form are open to spam/flooding, limited only by unverified Supabase platform limits.
- **P1, No backup or recovery procedure.** No backup schedule, export, `pg_dump`, or PITR is documented anywhere in the workspace. Effective redundancy today is only: local `data/tools.json` + the V2 artifact + `supabase-seed-tools.sql`. Supabase Free-plan retention limits were not verified.
- **P2, Secrets/config hygiene.** No `service_role` key exists anywhere in code (confirmed by grep; only a "Never put the service_role key here" comment in `lib/supabase.js`, and the project notes confirm it was never opened/copied). Good. But: the Supabase URL + anon publishable key are **hardcoded literals duplicated in two files** (`lib/supabase.js`, `scripts/sync-from-supabase.mjs`) instead of env vars; the anon key is publishable by design and safe to ship **only if RLS is live and correct** (see P0 above). No `.env` file exists, and `.gitignore` does **not** list `.env*`, so a future `.env` could be committed accidentally. GA4 ID is hardcoded in `app/layout.jsx` while a copy also sits in `site_settings` unread by the site.
- **P2, Admin route protection is client-side only.** `app/admin/page.jsx` is a plain static page rendering the dashboard; no middleware, no server-side guard, no role check in code; only `robots: { index: false, follow: false }`. All write protection depends on Supabase Auth + RLS. Acceptable for a static site **if** RLS is hardened (P0), but there is no defence in depth.
- **P2, Live RLS state not independently verified.** The schema file (with RLS + policies) was run on 2 Dec evening and reported successful, but this audit did not verify the live policies (dashboard access out of scope). A prior working note claiming "RLS exists only as a local SQL file" is **stale** (written before the schema run) and should not be relied on; equally, live enforcement should be tested with an anon-key probe before the admin goes live.
- **P3, No UPDATE policy on `newsletter_subscribers`** (safe default-deny; even an authenticated admin cannot UPDATE a subscriber row, only SELECT/DELETE). Not a vulnerability; noted for completeness.
- **No finding:** subscriber emails are rendered only inside the authenticated admin Newsletter section, with the note "Addresses are shown here only, for the digest. Never publish them." No email rendering on any public page (public pages show only the count, currently 0). No custom password storage; passwords are handled entirely by Supabase Auth. No sign-up link in the admin UI.
- **Unknown (not a finding):** dependency vulnerabilities, `npm audit` was not run; installed versions (Next 15.5.29, React 19.1, supabase-js 2.120.0, vercel/analytics 2.0.1) are all recent as of early Dec 2026, but no vulnerability verdict can be offered.

## 9. SEO findings

- **Verified good:** static generation (every page prebuilt HTML); sitemap submitted to GSC with Status **Success**, **1,045 discovered pages, 0 videos** (2 Dec 2026). Live `sitemap.xml` fetch reconciles to 1,045 by enumeration (494 review + 494 alternatives + 33 compare + 12 free-by-job + 6 section pages + 5 best-for + homepage); an exact raw-XML `<url>` count was not parsed, so 1,045 is a **reconciled estimate**, not an independently counted total. `robots.txt` is correct: `User-Agent: * / Allow: /` + sitemap line, no disallows. `/admin/` is not in the sitemap and is noindex. Per-tool canonicals exist in code (`app/[reviewSlug]/page.jsx` line 17, `app/compare/[pair]/page.jsx` line 29). `metadataBase` is set to `https://theaifact.com`. Sitemap entries carry `lastModified` (per-tool `lastChecked`) and `changeFrequency`. GSC property verified via HTML tag + Google Analytics (auto-verified, no DNS). Internal linking confirmed live: homepage → 12 comparisons; review pages → alternatives + directory; compare index → all 32 comparisons; free-by-job index → all 11 jobs; Top 5 → each tool review. **Zero broken internal links among the 14 URLs fetched.**
- **P1, No structured data (JSON-LD) anywhere.** Grep for `ld+json` / `application/ld` / `jsonLd` across `app/`, `components/`, `lib/` returned zero matches. Tool review pages have no Product/Review/FAQ schema despite having 5 FAQs per tool, a direct AEO/SEO gap for a facts directory.
- **P1, No Open Graph / Twitter metadata.** `app/layout.jsx` metadata has title, description, `metadataBase`, icons, GSC verification, but no `openGraph` or `twitter` fields. Share buttons exist, but shared links will render with generic previews. (Per-page OG was not found either; not fully verified across every page file.)
- **P1, Canonicals only on review + compare pages.** Only two files set a canonical (`[reviewSlug]`, `compare/[pair]`). The homepage, alternatives, free-by-job, best-for, top-5, new-tools, price-changes, stack-builder, tool-finder and submit pages have no explicit canonical in code. Low immediate risk (one URL per page), but inconsistent.
- **P1, www vs non-www redirect unverified.** `https://www.theaifact.com/` returned identical homepage text to the apex, but text fetch exposes no redirect/status information. If www serves the site separately instead of 301-redirecting to the apex, that is duplicate content. **Needs a header check (manual action).**
- **P2, Top 5 title/month mismatch.** `/top-5-new-tools/` H1 says "December 2026" but the `<title>` says "Top 5 New AI Tools of the Month: November 2026" (code line 15). Stale title in search results and tabs.
- **P2, Sitemap `lastModified` freshness is only as good as `lastChecked`.** 219 tools carry a `lastChecked` before 1 Dec (section 6), so their sitemap dates are stale; and the monthly refresh bumps `lastChecked` for 153 tools without re-verifying content (section 7), which inflates freshness signals.
- **P3, No duplicate-content issue found in the catalog itself** (0 duplicate slugs/names; the 3 shared official URLs are external vendor pages, not site duplicates). No keyword-stuffing or thin-content signal in the sampled pages; review pages are substantive (Quick answer, pros/cons, catch, FAQs).
- **CV, Meta descriptions and OG tags on live pages** could not be verified from live HTML (text fetch limitation); code shows per-tool `generateMetadata` titles/descriptions exist. **CV, Mobile rendering** not tested.

## 10. Performance findings

- **No measurements were taken.** No Lighthouse run, no Core Web Vitals numbers are reported here. Everything below is observed structure, not measured performance.
- **Observed (code + fetch):** fully static export served by Vercel CDN (no server round-trips); `images: { unoptimized: true }` (no Next image optimization, but there are almost no images, only small brand marks; vendor logos are initials tiles, so image weight is minimal); homepage extraction 546 lines, tool pages ~112 lines.
- **P1, The full 1.3 MB catalog ships to the browser.** Search/filter is client-side: `DirectoryBrowser.jsx` receives the entire 494-tool array as props, so every homepage visit downloads the whole catalog as JSON. Works at 494 tools; scales poorly toward the 1,500/month target (section 15).
- **P2, `/new-tools/` is a very large single page** (7,159 extracted lines, the whole catalog grouped by month). No pagination. Likely the heaviest page on the site.
- **P2, Vercel Analytics data flow unconfirmed.** `<Analytics />` is in the layout, but the beacon loads only if Web Analytics is enabled in the Vercel dashboard; not verified, so there may currently be no second analytics signal beyond GA4.
- **P3, No caching headers, font, or bundle analysis was performed** (out of scope for a text-fetch audit). No performance budget exists.

## 11. Infrastructure and cost observations

- **Hosting:** Vercel Hobby, **$0/month**. Standing user rule: no paid hosting until the site itself earns $20, then pay from that earning. Vercel Pro ($20/mo) deferred. Note: Vercel Hobby terms restrict it to personal/non-commercial use; the user was told this once and chose Hobby anyway. As the site adds affiliate/monetization features (roadmap phase 7), the Hobby plan becomes a compliance question, not just a cost question. P2.
- **Database:** Supabase Free plan, **$0/month**, no card on file, region Singapore. Free-plan limits/retention not verified. No backup (section 8, P1).
- **Analytics:** GA4 free; Vercel Analytics included with Hobby (data flow unconfirmed, section 10).
- **Email:** **$0, nothing connected.** No email service cost, but also no digest capability.
- **AI APIs:** **$0, none used** by the site or the cron scripts. All "AI" work is agent labour during cron/batch runs, which is the real (unbilled, unmetered) cost centre of the current pipeline.
- **Third-party integrations:** none beyond GA4, Vercel Analytics, Supabase. No affiliate network, no ad network, no CRM.
- **Potential bottlenecks:** (a) manual GitHub browser uploads are the deploy bottleneck and the source of failed intermediate builds (section 7); (b) client-side search shipping the full catalog (section 10); (c) agent-run crons do not scale linearly with the 50-tools/day target, each batch is manual agent work plus manual sync.
- **Backups/recovery:** none documented (section 8, P1). Redundancy is incidental (local JSON + artifact + seed SQL).
- **Unnecessary expenses:** none found. Current run-rate is $0. Adjacent user cost (not theaifact infrastructure, noted for completeness): Hostinger Premium Web Hosting for flickexplain.com expires **3 Dec 2026**; renewal $83.88/yr (was $155.88, save $72, discount valid until 3 Dec), per Hostinger mail 26 Nov 2026. The user has not answered the renewal offer. This is outside this audit's scope except as a cost note.
- **No paid service was purchased or activated by this audit.**

## 12. Existing reusable functionality

These work today and later phases should build on them rather than rebuild them:

- **Verified-facts data model** (`tools.json`): 25 fields per tool covering free limits, first paid price, commercial-use verdict, catch, pros/cons, use cases, alternatives, update history. The model is sound; only the `commStatus='paid'` value and cross-tab anomalies need cleaning (section 6).
- **Derived-content engine** (`lib/derived.js`, 729 lines): computed rankings, compare pairs/triples, jobs, audiences, FAQs, verdicts, all computed from the catalog, "nothing invents a price". Reusable for every future guide/comparison.
- **Static generation pipeline:** `generateStaticParams` + `generateMetadata` per tool/pair/job; sitemap + robots generation from the same data. 1,048 HTML files build cleanly.
- **Client-side interactive components:** `DirectoryBrowser` (search/filter/paginate), `QuizClient` (hard-filter scoring), `StackBuilderClient` ($0-total honesty rule), `ComparePicker`, `WhatsNew`, `ShareButtons`, `BackToTop`. All operate on the static JSON with no backend.
- **Supabase write paths with fallback:** newsletter + submissions insert to Supabase with localStorage fallback; admin CRUD + auto price-change logging; prebuild sync with fail-safes (guard threshold aside, the mechanism is right).
- **Admin dashboard UI** (7 sections, 1,056 lines): complete in code; needs only the auth user + finished seed + RLS hardening to go live.
- **Daily-watch + monthly-refresh cron definitions** with verification rules and logging conventions.
- **Brand assets:** green F-face mark (`mark-green.png`, favicon square), applied consistently in header/footer/favicon.

## 13. Missing features

(Existing gaps relative to the stated long-term goal of an "AI Intelligence & Decision Platform". None of these were promised for this phase; listed for roadmap input.)

- **Live admin:** admin Auth user not created; seed incomplete; admin not verified live. (Blocker, section 15.)
- **Email sending:** newsletter collected (0 subscribers) but no digest ever sent; no email service connected.
- **Automated price/free-plan/commercial-use monitoring:** all re-checks are manual agent work; no scraper, no diffing, no alerting.
- **Vendor logos:** every card and review page shows initials tiles; no logo field in `tools.json`, no logo column mapped in the sync script, `public/` holds only brand marks.
- **User accounts / personalization:** no public accounts, bookmarks, saved stacks, or ratings.
- **Structured data (JSON-LD)** and Open Graph metadata (section 9).
- **Search scalability:** no server-side search; full catalog ships to the browser.
- **Deploy automation:** no CI/CD, no git CLI auth; manual delete-then-upload browser uploads.
- **Backup/recovery** (section 8).
- **Rate limiting / CAPTCHA** on public forms (section 8).
- **Affiliate/monetization:** nothing (no links, disclosure, or tracking).
- **Content gaps in code (unreconfirmed):** batch-8 comparison pairs/triples and Best-for additions reported missing from code in prior notes; not re-confirmable from code alone (section 4).
- **Ideas not built:** "New this week" section, new-vs-popular comparisons, Editor's Picks, free-limit/commercial-use filter URLs, llms.txt, moderated ratings, paid featured tier (only after traffic exists).

## 14. Critical bugs and technical debt

| # | Issue | Priority | Evidence |
|---|---|---|---|
| 1 | Prebuild sync can overwrite 494-tool file with partial Supabase data (300 rows passes the 50% guard); `mapRow()` drops `website`/`logo_url` | P0 | `scripts/sync-from-supabase.mjs`; live table 300/494 at 22:37 +06, 2 Dec 2026 |
| 2 | Any authenticated user = full admin (role-only RLS, no UID/role check); email sign-up setting unverified | P0 | `supabase-schema.sql` RLS policies; `components/AdminDashboard.jsx` session-only gate |
| 3 | No rate limiting / CAPTCHA on anon inserts or admin login | P1 | Zero grep hits for rate-limit/captcha terms across `app/`, `components/`, `lib/`, `scripts/` |
| 4 | No backup / recovery procedure | P1 | No backup docs or scripts found in workspace |
| 5 | No JSON-LD structured data; no Open Graph/Twitter metadata | P1 | Zero grep hits; `app/layout.jsx` metadata block |
| 6 | Canonicals only on review + compare pages | P1 | Grep: canonical only in `app/[reviewSlug]/page.jsx:17`, `app/compare/[pair]/page.jsx:29` |
| 7 | www vs non-www redirect unverified (possible duplicate serving) | P1 | `www.theaifact.com` returns identical text; no header/status data available |
| 8 | Price-change feed holds 12 records while `tools.json` holds 71 updates; seed coverage 12/71 | P1 | `data/meta.json` (12) vs `tools.json` updates total (71) |
| 9 | 219 tools (44%) last checked before 1 Dec 2026; homepage "checked 2026-12-02" is the max date, not per-tool | P1 | `lastChecked` distribution, section 6 |
| 10 | Full 1.3 MB catalog ships to browser for client-side search | P1 | `components/DirectoryBrowser.jsx` receives full tools array as props |
| 11 | Batch-8 compare pairs/triples + Best-for additions not confirmed in code (needs artifact comparison) | P1 | `lib/derived.js` has 13 pairs + 19 triples; prior notes report batch-8 additions missing; not re-confirmable here |
| 12 | Delete-then-upload deploys cause failed intermediate Vercel builds | P1 | Memory 2 Dec: `app/layout.jsx` delete commit failed build ("no root layout") |
| 13 | Top 5 page `<title>` says November 2026, H1 says December 2026 | P2 | `app/top-5-new-tools/page.jsx:15`; live page confirms |
| 14 | Undocumented `commStatus='paid'` (14 tools) + 8 hasFree/commStatus cross-tab anomalies | P2 | Computed from `tools.json`, section 6 |
| 15 | Monthly refresh bumps `lastChecked` for 153 tools without re-verifying content | P2 | Memory 1 Dec run; cron definition |
| 16 | Stale untracked data files (250-tool snapshot): `data/chunks/`, `data/new-tools/`, `data/slugs-chunk-*/`, `data/tools-summary.json`, `data/sync-2026-12-02/`, unused by any code, confusion risk | P2 | `git status` (untracked); grep finds no imports |
| 17 | README stale: claims newsletter/submissions are "stored in the browser (localStorage)", they now go to Supabase first | P2 | `README.md` vs `lib/newsletter.js`, `app/submit-a-tool/page.jsx` |
| 18 | `/new-tools/` oversized single page (7,159 extracted lines) | P2 | Live fetch 2 Dec |
| 19 | Hardcoded Supabase URL + anon key duplicated in two files; `.gitignore` lacks `.env*`; no env vars at all | P2 | `lib/supabase.js`, `scripts/sync-from-supabase.mjs`, `.gitignore` |
| 20 | Vercel Analytics data flow unconfirmed (may not be collecting) | P2 | `<Analytics />` present; dashboard enablement not verified |
| 21 | Vercel Hobby (personal/non-commercial terms) hosting a site heading toward monetization | P2 | User decision 2 Dec (informed); revisit before phase 7 |
| 22 | "Email address" label clipping in newsletter form (known, unfixed) | P3 | Prior notes; `components/NewsletterBox.jsx:41` |
| 23 | 4 tools with empty `freePros`; 9 with empty `alternatives` | P3 | Computed from `tools.json` |
| 24 | 3 shared `officialUrl` groups (vendor pricing page shared by 2 tools) | P3 | Computed from `tools.json` |
| 25 | No index on `tools.category` / `has_free` / `price_changes.change_date` | P3 | `supabase-schema.sql` (no `CREATE INDEX`) |
| 26 | Hidden tool-list txt files stale (latest states 444, pre-batch-8) | P3 | `hidden_files/tool-list-2026-12-02.txt` |
| 27 | `data/meta.json` `newsletterSubscribers: 0` is a static file value, not a live count | P3 | `data/meta.json`; live count lives in Supabase, unread by the site |

## 15. Recommended improvements

Prioritized; each maps to a roadmap phase in `IMPLEMENTATION-ROADMAP.md`. P0 items are blockers and must come first.

**P0, do before anything else:**
1. **Finish the Supabase seed and verify 494 rows, then do not build until verified.** Then raise the prebuild guard (require ≥ 95% of local count, not 50%) and map `website`/`logo_url` in `sync-from-supabase.mjs`. (Issues 1.)
2. **Harden admin authorization before creating the admin user:** verify email sign-up is disabled in the Supabase dashboard; add a UID allowlist (or admin-role check) to all RLS write policies; then create the admin user for rafiul12918@gmail.com and test login at theaifact.com/admin/ after a redeploy. (Issue 2.)

**P1, next:**
3. Add rate limiting / CAPTCHA to the two anon-INSERT forms and the admin login (or Supabase-side protections + a honeypot as a minimum).
4. Add JSON-LD (FAQ + Product/ItemList schema) to review, comparison and list pages; add Open Graph/Twitter metadata; add canonicals to all page types.
5. Verify the www → apex redirect with a header check; fix in Vercel if www serves separately.
6. Flatten all 71 per-tool `updates` into the `price_changes` seed (data already exists in `tools.json`; no re-research needed) so the feed and the table agree.
7. Set up a backup: scheduled Supabase export + keep `tools.json` as the versioned source of truth in git (it already is; formalize the habit).
8. Re-check the 219 tools with `lastChecked` before 1 Dec 2026, and stop bumping `lastChecked` without a real re-verification.
9. Reconcile batch-8 (and batch-6) comparison pairs/triples against the V2 artifact and add the missing ones to `lib/derived.js`; confirm Best-for additions are covered by the computed guides.
10. Replace manual delete-then-upload GitHub uploads with a safer deploy path (git CLI auth or Vercel CLI deploy) to end the broken-intermediate-build pattern.

**P2, after P1:**
11. Fix the Top 5 `<title>` month; fix newsletter label clipping; clean the `commStatus='paid'` value and the 8 cross-tab anomalies.
12. Move Supabase URL/key (and GA4 ID) to env vars; add `.env*` to `.gitignore`; deduplicate the hardcoded values.
13. Confirm Vercel Analytics is enabled and collecting; if not, enable it or remove the component.
14. Paginate `/new-tools/`; plan server-side or paginated search before the catalog grows past ~1,000 tools.
15. Remove or archive the stale untracked data files (`chunks/`, `new-tools/`, `slugs-chunk-*/`, `tools-summary.json`, `sync-2026-12-02/`); update the README's storage claim.

**P3, routine:**
16. Fill the 4 empty `freePros` and 9 empty `alternatives` arrays; add the missing DB indexes; refresh the hidden tool-list snapshots.

---

## Appendix, evidence index

- Code: `~/workspace/theaifact-site/`, `package.json`, `next.config.mjs`, `app/layout.jsx`, `app/[reviewSlug]/page.jsx`, `app/compare/[pair]/page.jsx`, `app/top-5-new-tools/page.jsx`, `app/sitemap.js`, `app/robots.js`, `lib/data.js`, `lib/derived.js`, `lib/newsletter.js`, `lib/supabase.js`, `components/AdminDashboard.jsx`, `components/DirectoryBrowser.jsx`, `components/NewsletterBox.jsx`, `components/ToolCard.jsx`, `scripts/sync-from-supabase.mjs`, `data/tools.json`, `data/meta.json`.
- Supabase: `~/workspace/goals/ai-tools-facts-directory/hidden_files/supabase-schema.sql`, `supabase-seed-tools.sql`, `supabase-project.md`, `github-sync-2026-12-02-admin.md`.
- Automation: `~/workspace/goals/ai-tools-facts-directory/crons/daily/ai-tools-daily-new-tool-watch__daily@09:06:49_user_current.md`, `crons/monthly/ai-tools-facts-monthly-refresh__monthly@1-10:38:09_user_current.md`.
- Logs: `~/memory/2026-12-01.md`, `~/memory/2026-12-02.md`, `~/MEMORY.md`.
- Live: `https://theaifact.com/` (homepage, `/chatgpt-review/`, `/alternatives/chatgpt/`, `/compare/chatgpt-vs-claude/`, `/compare/`, `/tool-finder/`, `/stack-builder/`, `/price-changes/`, `/free-ai-tools/`, `/free-ai-tools/writing/`, `/best-free-ai-tools-for-bloggers/`, `/top-5-new-tools/`, `/new-tools/`, `/submit-a-tool/`, `/admin/`, `/sitemap.xml`, `/robots.txt`, `https://www.theaifact.com/`), text fetches, 2 Dec 2026 ~22:40 Asia/Dhaka.

*End of audit. No production code, data, deployment setting, or scheduled job was changed by this audit.*
