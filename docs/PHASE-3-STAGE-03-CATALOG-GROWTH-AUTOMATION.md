# Phase 3 Stage 03: Catalog Growth and Automation

Date: 12 December 2026. Status: local implementation and isolated testing
complete. No production database change, no GitHub push, no deployment and
no automatic publication. Consolidated production approval is requested at
the end of this document. Stage 04 has not started.

## Architecture

All new code lives in `scripts/catalog-growth/` and reuses existing systems:
the Task 08 metadata discovery fetcher (`scripts/metadata-discovery.mjs`,
SSRF-safe), the catalog QA validator
(`scripts/sync-lib/qa-validate.mjs`), the existing sync and submission
review flows, and the Stage 02 newsletter system for drafts.

Pipeline: Discovery, Deduplication, Fact Sheet, Source Verification,
Metadata, Catalog QA, Approval, Publication, Backup.

Modules:

- `config.mjs`: schedule definitions, limits (concurrency 4, 10 second
  timeout, 3 retries, exponential backoff from 30 seconds, 30 day
  verification interval, outdated after 45 days) and
  `AUTO_PUBLISH_ENABLED = false`.
- `discovery-queue.mjs`: persistent JSON queue. Dedupe against the catalog
  and the queue by slug, normalised name and domain, so renamed products
  and duplicate submissions are caught. Statuses: discovered,
  pending-verification, verified, rejected, duplicate, published, each
  transition recorded in entry history.
- `fact-sheet.mjs`: structured fact sheets covering free-plan availability,
  subscription pricing, usage and credit limits, card requirements,
  commercial-use status, trial limitations, platforms, website and logo
  metadata. A known value requires a source and a verification date;
  anything else is stored as unknown and never invented. Unknown card
  requirement maps to null, which the site displays as Not stated. Unknown
  free access blocks publication.
- `pricing-detector.mjs`: diffs observed facts against catalog records for
  free access, price, card requirement and commercial use. A change is
  confirmed only from an official source with a check date. A failed fetch
  is recorded as a source failure, never as a change, so temporary outages
  cannot overwrite verified facts.
- `verification-scheduler.mjs`: priority score from record age, historical
  change frequency and missing metadata; confidence by source quality
  (official and documentation high, announcement medium, secondary low);
  retry queue with bounded backoff and exhaustion; checkpoint snapshots
  for resumable runs.
- `publishing-pipeline.mjs`: builds an exact publication manifest with a
  SHA-256 checksum, runs the existing QA validator, enforces a
  consolidated batch approval gate (one approval for the batch, not per
  tool), and generates a rollback plan (remove added slugs, restore
  updated rows from the pre-publication backup, re-run QA and sitemap
  checks). The publish function throws while automatic publication is
  disabled.
- `dashboard.mjs`: JSON aggregation for the central admin overview:
  published tools, discovered, pending verification, verified awaiting
  publication, duplicates, confirmed and unconfirmed pricing changes,
  source failures, outdated records, failed and exhausted verifications,
  missing website and logo counts, publication queue size and automation
  health with last run times.
- `newsletter-draft.mjs`: weekly digest draft built only from verified new
  tools and confirmed pricing changes. Status is always
  draft-pending-editorial-approval; nothing is sent.
- `components/CatalogGrowthAdmin.jsx`: presentational admin component
  receiving the dashboard JSON. It is not wired into production navigation.

## Automation schedules (prepared, not activated)

All times Asia/Dhaka, defined in `config.mjs`:

- Daily discovery: 09:06 daily, extending the existing daily watch.
- Pricing checks: 10:15 Monday and Thursday.
- Metadata recovery: 11:30 Tuesday.
- Verification: 12:45 daily, highest priority records first.

Bounded concurrency, caching of fetched pages per run, exponential backoff
and checkpoint recovery are configured in `LIMITS`. No new scheduled job
has been created; activation needs production approval.

## Test results

Isolated fixtures only, no network, no production data touched:

- `scripts/catalog-growth/catalog-growth.test.mjs`: 7 of 7 pass. Covers
  dedupe by slug, name and domain with queue persistence; unknown handling
  and source plus date requirement; pricing diff with confirmed change
  versus source failure; verification priority and retry backoff; pipeline
  manifest, approval gate, rollback plan and disabled auto-publish;
  dashboard aggregation; newsletter draft verified-only filtering.
- Existing regression suites still pass: `scripts/qa-validate.test.mjs`
  and `scripts/metadata-discovery.test.mjs`, 15 of 15 pass.

## Limitations

- Discovery sources are not yet connected to live feeds; the queue accepts
  candidates from the existing daily watch and manual research. Source
  adapters for launch listings need production approval and must stay
  within free, permitted access only.
- Fact extraction from pricing pages is not automated; fact sheets are
  generated from verified observations, and extraction heuristics would
  need their own accuracy testing before any reliance.
- The dashboard component is presentational only; wiring it into the admin
  dashboard is a production change.
- Pricing observation fetching will reuse the SSRF-safe metadata fetcher;
  page-structure changes will surface as source failures, by design.
- No paid APIs, subscriptions, trials or billable services are used.

## Production activation plan (requires consolidated approval)

1. Verified backup with Drive copy before any change.
2. Push `scripts/catalog-growth/`, the admin component and this document;
   confirm the live site and 1,403 sitemap URLs are unchanged.
3. Create the four scheduled jobs from `config.mjs` in report-only mode:
   discovery queue, pricing diffs and verification priorities are reported
   to the owner, nothing is published.
4. Run one consolidated batch through the full pipeline with owner
   approval of the manifest before publication; verify rollback plan and
   post-publication backup.
5. Wire the dashboard aggregation into the admin page behind the existing
   admin authentication.
6. Enable newsletter draft generation from confirmed changes, still behind
   editorial approval.
7. Automatic production publication stays disabled until separately
   approved after at least one successful supervised batch.

Google indexing P0 monitoring and the 10-page content pilot monitoring
remain active and unchanged.
