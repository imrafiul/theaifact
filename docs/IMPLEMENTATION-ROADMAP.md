# The AI Fact, Implementation Roadmap

**Source:** findings of `docs/PROJECT-AUDIT.md` (Phase 1, Task 01, 2 December 2026).
**Status:** planning only. No phase below has been started. Do not begin implementation until instructed.
**Standing constraints carried from the audit:** the site stays a static Next.js export unless a phase explicitly justifies a change; no paid hosting until the site itself earns $20; never use the em dash character in theaifact content; card button stays exactly "Full facts"; every tool fact is verified against its official pricing page before publishing; never invent a number.

## How to read this roadmap

- Phases are ordered by dependency, not by excitement. Phase 1 is a hard gate: nothing that builds, deploys, or writes to Supabase should start until it is done.
- Each phase lists its goal, the audit findings it closes (issue numbers refer to `PROJECT-AUDIT.md` section 14), its dependencies, and its exit criteria (how you know it is done).
- The daily-50 tool growth and the daily-watch / monthly-refresh crons continue in parallel throughout; they are operations, not phases, and they must not be paused for build work.

## Phase 1, Project Audit & Foundation

**Goal:** finish the Supabase cutover safely and make the admin usable. Closes audit P0s.

| # | Task | Closes |
|---|---|---|
| 1.1 | Finish the Supabase seed; verify `tools` = **494** rows and `price_changes` = **12** rows by count query. Do not run any build until the count is verified | P0-1 |
| 1.2 | Harden the prebuild sync: raise the row-count guard from 50% to ≥ 95% of the local count; map the dropped `website` and `logo_url` columns in `mapRow()` | P0-1 |
| 1.3 | Verify email sign-up is **disabled** in the Supabase dashboard (Authentication → Providers). This is the single control behind the role-only RLS | P0-2 |
| 1.4 | Add a UID allowlist to the RLS write policies (or an admin-role check) so "any authenticated user = admin" is no longer true | P0-2 |
| 1.5 | Create the admin Auth user (rafiul12918@gmail.com) in the Supabase dashboard; confirm the password/reset flow with the user; never put the password in chat or code | Blocker |
| 1.6 | Trigger a Vercel redeploy; verify admin login works at theaifact.com/admin/ and that the dashboard stats match the live tables | Blocker |
| 1.7 | Verify live RLS with an anon-key probe (anon can read `tools`/`price_changes`, cannot read `newsletter_subscribers`/`submissions`/`site_settings`, cannot write `tools`) | P2 (audit §8) |
| 1.8 | Record the finished state: update MEMORY.md (seed complete, admin live, RLS verified) |, |

**Dependencies:** the in-progress seeding browser task must finish (1.1). The user must confirm the admin password flow (1.5).
**Exit criteria:** seed verified at 494; prebuild guard hardened; sign-up disabled + UID allowlist live; admin login verified in a browser; RLS probe passes.
**Do not:** run a build, deploy, or create the admin user before 1.1–1.4 are done.

## Phase 2, Data Intelligence & Automation

**Goal:** make the catalog's freshness and price-change detection real instead of manual, and fix the known data debts.

| # | Task | Closes |
|---|---|---|
| 2.1 | Flatten all 71 per-tool `updates` from `tools.json` into the `price_changes` table/seed (data already exists; no re-research). Feed and table must agree | P1-8 |
| 2.2 | Clean the commercial-status data: define the `commStatus` value set in one place (resolve undocumented `paid`, 14 tools); fix the 8 hasFree/commStatus cross-tab anomalies; fill the 4 empty `freePros` and 9 empty `alternatives` | P2-14, P3-23 |
| 2.3 | Re-check the 219 tools with `lastChecked` before 1 Dec 2026; stop the monthly refresh from bumping `lastChecked` without a real re-verification (date must mean "checked") | P1-9, P2-15 |
| 2.4 | Reconcile batch-8 (and batch-6) comparison pairs/triples against the V2 artifact; add the missing pairs/triples to `lib/derived.js`; confirm Best-for additions are covered by the computed guides | P1-11 |
| 2.5 | Build the first automated price monitor (smallest useful version): scheduled re-fetch of official pricing pages for a rotating slice of the catalog, diff against `tools.json`, open a review queue (never auto-publish a price change) | P1 (automation §7) |
| 2.6 | Add data validation to the pipeline: reject a tool record with an unknown `commStatus`, an empty required field, or a duplicate slug before it reaches `tools.json` | P2-14 |
| 2.7 | Set up backup: scheduled Supabase export + keep `tools.json` as the versioned source of truth in git; document the restore steps | P1-4 |

**Dependencies:** Phase 1 (admin + seed must be live before 2.1/2.5 write to Supabase). 2.5 needs a decision on where the monitor runs (cron agent task vs a small script), decide in-phase, do not pre-build.
**Exit criteria:** `price_changes` = 71 records; zero unknown `commStatus` values; zero tools with stale `lastChecked` older than one refresh cycle; a documented backup that has been test-restored once (or at least test-exported).

## Phase 3, Existing Feature Improvements

**Goal:** fix what the audit found broken or weak in the features that already exist. No new features.

| # | Task | Closes |
|---|---|---|
| 3.1 | Add rate limiting / CAPTCHA (or Supabase-side protections + honeypot as a minimum) to newsletter signup, tool submission, and admin login | P1-3 |
| 3.2 | Fix the Top 5 `<title>` month (November → December) and add a check that title month always matches H1 month | P2-13 |
| 3.3 | Fix newsletter "Email address" label clipping | P3-22 |
| 3.4 | Paginate `/new-tools/`; plan search scaling (server-side or paginated search) before the catalog passes ~1,000 tools | P2-18, P1-10 |
| 3.5 | Move Supabase URL/key and GA4 ID to env vars; add `.env*` to `.gitignore`; remove the duplicated hardcoded literals | P2-19 |
| 3.6 | Update the README (newsletter/submissions now go to Supabase first); archive the stale untracked data files (`chunks/`, `new-tools/`, `slugs-chunk-*/`, `tools-summary.json`, `sync-2026-12-02/`) | P2-16/17 |
| 3.7 | Confirm Vercel Analytics is enabled and collecting; if not, enable it or remove the component | P2-20 |
| 3.8 | Verify the quiz and stack builder interactively in a live browser (rendering, scoring, copy-to-clipboard); fix anything the text-fetch audit could not see | CV (§4) |
| 3.9 | Replace manual delete-then-upload GitHub uploads with a safer deploy path (git CLI auth or Vercel CLI) to end broken intermediate builds | P1-12 |

**Dependencies:** Phase 1 (3.9 changes the deploy path; 3.1 touches the same forms the admin uses). 3.4 needs the catalog-size decision from Phase 2.
**Exit criteria:** zero P2/P3 issues from audit §14 remaining, except items explicitly deferred with a reason; quiz/stack builder verified working in a live browser.

## Phase 4, New Interactive Tools

**Goal:** add the interactive decision tools that turn a directory into a decision platform. Build only after the foundation and existing features are sound.

| # | Task | Notes |
|---|---|---|
| 4.1 | Vendor logos on cards and review pages (real logos, verified; initials tiles as fallback) | Closes the oldest visual gap; needs a logo source + the `logo_url` mapping fixed in Phase 1 |
| 4.2 | Free-limit / commercial-use filter URLs (shareable, e.g. free-only + commercial-OK as URL params) | Builds on `DirectoryBrowser.jsx` |
| 4.3 | New-vs-popular comparisons + Editor's Picks | Builds on `lib/derived.js` |
| 4.4 | "New this week" homepage section | Builds on `addedAt` data |
| 4.5 | Public user accounts: bookmarks + saved stacks (Supabase Auth, RLS-scoped per user) | **Requires** the Phase 1 RLS hardening to be real; do not build on role-only RLS |
| 4.6 | Moderated ratings/reviews (if wanted; needs a moderation queue in the admin) | Depends on 4.5 + admin moderation UI |

**Dependencies:** Phases 1–3. 4.5/4.6 must not start before the RLS model supports per-user rows.
**Exit criteria:** each tool ships with a live-browser verification; no new tool degrades homepage load (watch the full-catalog JSON problem from Phase 3).

## Phase 5, Audience & Retention

**Goal:** turn collected emails into an audience. This phase is blocked until an email service exists.

| # | Task | Notes |
|---|---|---|
| 5.1 | Connect an email service (free tier first) and send the first weekly free-tools digest to collected subscribers | The signup copy currently promises "No emails are sent yet", update the copy when sending starts |
| 5.2 | Digest automation: generate the weekly digest from new tools + price changes (review before send; never auto-send unverified facts) | Reuses the daily-watch output |
| 5.3 | On-site retention: newsletter placement review, "new this week" email tie-in, submission thank-you flow | Small, after 5.1 works |
| 5.4 | Revisit the daily-50 growth target against list quality (50/day is only worth it if verification keeps up; Phase 2.3 is the check) | Operations decision, not code |

**Dependencies:** Phase 1 (subscriber data must live in Supabase, not localStorage, before sending). Email service choice needs the user's approval (free tier, provider).
**Exit criteria:** first digest sent and delivered; unsubscribe + sender identity working; subscriber count no longer 0 in a meaningful sense.

## Phase 6, Authority & Organic Growth

**Goal:** make the verified facts findable and citable.

| # | Task | Closes |
|---|---|---|
| 6.1 | JSON-LD structured data (FAQ + Product/ItemList) on review, comparison and list pages | P1-5 |
| 6.2 | Open Graph / Twitter metadata + canonicals on all page types | P1-5/6 |
| 6.3 | Verify www → apex redirect with a header check; fix in Vercel if www serves separately | P1-7 |
| 6.4 | `llms.txt` (and/or `llms-full.txt`) so AI assistants can cite the verified facts | Idea, unbuilt |
| 6.5 | Content authority: keep the monthly refresh honest (Phase 2.3), publish a public "how we check" methodology page from the existing footer copy, and keep the dated price-change feed complete | Trust |
| 6.6 | Measure: confirm GA4 + Vercel Analytics both collecting; set a baseline (traffic, top pages, CTR) before judging any growth work | Needs Phase 3.7 |

**Dependencies:** Phases 1–3 (canonical/OG work touches the same layout files as Phase 3). 6.3 needs a manual header check.
**Exit criteria:** JSON-LD + OG present and validated (Rich Results test or equivalent); www redirect confirmed; analytics baseline recorded.

## Phase 7, Monetization

**Goal:** earn the first $20 the hosting rule requires, then fund paid hosting from it. **Do not start before Phases 1–6 are done and real traffic exists.**

| # | Task | Notes |
|---|---|---|
| 7.1 | Affiliate links on tool pages (verified, disclosed, `rel="sponsored"`, only where the vendor has an affiliate program and the fact stays neutral) | No affiliate code exists today; disclosure must be built, not bolted on |
| 7.2 | Labelled featured placement / fast-track listing (only after the written traffic trigger from the premium-packages research: free now, $19–$29 fast-track after first traffic, $49–$99 featured only later) | Do not sell before traffic exists |
| 7.3 | Revisit hosting: move Vercel Hobby → paid **from site earnings** once the $20 threshold is met (standing user rule). Hobby's personal/non-commercial terms are the trigger, not just cost | P2-21 |
| 7.4 | Optional: sponsored Best-for guide slots, clearly labelled, never affecting rankings | Only if 7.1/7.2 prove the model |

**Dependencies:** real traffic (Phase 6 baseline), a written traffic trigger, and the user's explicit go-ahead per item. **Do not** pre-sell, pre-build checkout, or add affiliate links speculatively.
**Exit criteria:** first affiliate/disclosure live and correct; first $20 earned; hosting moved to paid from earnings.

## Phase 8, Final Release

**Goal:** a clean, documented, maintainable release of the platform.

| # | Task | Notes |
|---|---|---|
| 8.1 | Full regression pass: every route, form, quiz, stack builder, comparison, admin section verified in a live browser (the checks this audit could not do by text fetch) | Closes all remaining CV items |
| 8.2 | Performance pass: Core Web Vitals measured (Lighthouse), budgets set, `/new-tools/` and homepage weight re-checked at the then-current catalog size | Closes audit §10 "no measurements" |
| 8.3 | Security pass: re-run the audit §8 checklist (RLS probe, rate limits, sign-up setting, dependency audit with `npm audit`, backup restore test) | Closes audit §8 |
| 8.4 | Documentation: update README, `docs/PROJECT-AUDIT.md` (mark fixed items), and this roadmap with what actually shipped vs what was deferred and why |, |
| 8.5 | Release note: what changed since the audit, in one short page/post for the user to approve | User-facing, short and simple per their preference |

**Dependencies:** Phases 1–7 (or an explicit decision to defer a phase, recorded in 8.4).
**Exit criteria:** regression + performance + security passes all green; docs current; release note approved by the user.

## Recommended order (summary)

1. **Phase 1 now**, it is a hard gate (P0s + admin blocker). Estimated scope: small (dashboard checks + one user + one redeploy + verification).
2. **Phase 2 next**, data debts and the first automation; makes the catalog trustworthy at scale.
3. **Phase 3 in parallel with Phase 2 where files do not conflict**, existing-feature fixes; several are one-line changes.
4. **Phase 4**, new tools, only on the hardened foundation.
5. **Phase 5**, audience, once an email service is chosen.
6. **Phase 6**, SEO/authority, once content and analytics are solid.
7. **Phase 7**, monetization, only after traffic + the written trigger.
8. **Phase 8**, final release and re-audit.

**What not to do:** do not start Phase 4–7 work before Phase 1 is complete; do not run a build while the Supabase seed is unverified; do not create the admin user before the sign-up setting and RLS allowlist are in place; do not sell anything before traffic exists.

---

*Companion document: `docs/PROJECT-AUDIT.md` (Phase 1, Task 01, 2 December 2026).*
