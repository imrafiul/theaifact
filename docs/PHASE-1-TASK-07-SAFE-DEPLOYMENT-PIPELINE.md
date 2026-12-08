# Phase 1, Task 07: Safe GitHub Deployment Pipeline

Date: 4 December 2026. Site: theaifact.com (the AI Tools Facts
Directory).
Scope: audit the existing deployment pipeline (point 1), prepare a
controlled release workflow on an isolated branch (point 2), resolve
the migration dependencies (point 3), complete the form-switch code
(point 4), fix the price-history trigger (point 5), build and run the
release pipeline in isolation (point 6), prepare staging verification
(point 7), prepare the production release plan (point 8), and deliver
the deployment documents (point 9).
Status: COMPLETE, local only. Task 05B local implementation is
accepted and was not repeated. Nothing in this task was deployed to
production, pushed to GitHub, committed, applied to production, or
run as a production build against the live database. Local
production-style builds using isolated, validated fixtures were run,
as authorized.

## Verdict

The release is prepared and verified in isolation, and it stops at
the approval gate by design. The pipeline passes all 12 stages, the
regression re-run is 753 of 753, the staging verification passes
every item, and the release sequence is updated and exact. What
remains is the owner's per-stage approval and the production
execution itself (see "Remaining production blockers").

- Point 1, pipeline audit: PASS
- Point 2, release branch: PASS
- Point 3, migration dependencies: PASS
- Point 4, form-switch implementation: PASS
- Point 5, v3 trigger fix: PASS
- Point 6, release pipeline: PASS (12 stages, stops at the gate)
- Point 7, staging verification: PASS (every item)
- Point 8, production release plan: PASS
- Point 9, deliverables and regression re-run: PASS (753 of 753)

## 1. Point 1: audit of the existing deployment pipeline: PASS

Full report: task07-2026-12-04/point1-2/TASK-07-POINT1-2-AUDIT-REPORT.md.

- Local HEAD: 21073efdeb47a8d85a1a0a8cc16f24552ff2dd0b ("Online admin
  dashboard on Supabase"), on branch main, 10 commits. Remote HEAD:
  5051a238482a56a39325717551d2e547aab934fa (verified live with
  git ls-remote). The local repo is BEHIND the remote: remote commits
  after 21073ef were made via browser uploads. Local main has no
  upstream tracking. Remote: origin https://github.com/imrafiul/theaifact.git.
- Working tree at task start: 10 modified files and 38 untracked
  paths. No CLI git auth exists on this VM; past uploads went through
  the browser web UI.
- There is no vercel.json and no .github/workflows in the repo, so
  there is no repo-side build configuration and no CI workflow.
  Build settings live in the Vercel dashboard (framework preset
  Next.js, default build command). The Vercel project "theaifact" is
  connected to the repo and auto-deploys the production branch on
  push. Environment variables for the build: SUPABASE_URL,
  SUPABASE_ANON_KEY (publishable only), SYNC_MODE (required, no
  default), SYNC_PAGE_SIZE (default 1000). No service_role key is in
  any environment file or frontend code.
- Build: `next build` with prebuild
  `node scripts/sync-from-supabase.mjs --mode=validated`. The
  validated sync runs before every build: field-level approvals
  (exact match), paginated fetch with Content-Range check, slug-set
  and fact-change validation, staged atomic writes with backup and
  lock, crash-recovery journal, lock replaced ONLY when its recorded
  pid is dead. A failed validation fails the sync, which fails the
  prebuild, which fails the Vercel build. A failed build is not
  promoted.
- Static export: next.config.mjs has output "export",
  trailingSlash true, images unoptimized. The last production build
  produced 1,048 pages.
- Current deployment method: code is uploaded to GitHub through the
  browser web UI, and a push to the production branch triggers a
  Vercel production build and deployment. A push to any other branch
  cannot produce a production deployment (Preview only, if
  configured).
- Rollback paths that exist today: re-promote a previous Vercel
  deployment from the dashboard (instant rollback); push a revert
  commit; each database migration has a tested rollback file, with
  the trigger and the dashboard code rolling back together and
  migration 01 rolling back only after the old dashboard code is
  restored.
- Gap found: there is no CI workflow in the repo, so the "tests must
  pass before release" rule is currently a manual gate, not an
  automated one. It is recorded as a requirement; no workflow file
  was created in this task.
- Integrity confirmations: data/tools.json md5
  c1ecc4069158ab81a62aa1387ad921c9, data/meta.json md5
  35296c9556832d54efe3797ccf2d03a1, .env.local unchanged (600, 119
  bytes, md5 4d560a4d43d1e02965f5d1ef1dea4e45). The three backup
  schedules were not touched. No production role, policy, or grant
  was changed. No migration was applied.

## 2. Point 2: safe GitHub integration: PASS

Full report: the point 1-2 audit report, section 2.

- Release branch: release/phase-1-task-07, base 21073ef, created
  with `git branch` only, without checkout, so the working tree and
  the index were never disturbed. The branch was NOT pushed. It
  exists locally only.
- Production revision preserved two ways: the live production commit
  5051a23 (re-promote it from the Vercel dashboard to restore it),
  and the local base 21073ef (the release branch points at it).
- .gitignore gap fixed: .pgpass, backup keys (*.pem, *.key), and
  database dumps (*.dump) were NOT covered. Appended to .gitignore
  (now staged). No such file exists in the repo today, so nothing
  was at risk, but the gap was real.
- Secret scan of the staged set: the admin UID appears in 0 staged
  files (9 UUID-pattern strings exist, zero match by sha256 hash);
  1 password-assignment match (test fixtures only); 1 private key
  header (a FAKE fixture string); 1 service-role key assignment (a
  placeholder in the functions README, not a value); 0 sk-/AKIA
  keys; 1 JWT fragment (fabricated test key). No real credential
  value is staged. Known accepted finding: lib/supabase.js (tracked,
  in HEAD 21073ef, unmodified, NOT staged) hardcodes the publishable
  anon key as a fallback; it is public by design, gated by RLS, and
  already on GitHub.
- Migrations copied into supabase/migrations/ (byte-identical to
  their sources, 0 UUIDs, 0 passwords, 0 service_role values, 0
  api-key matches): 03 plus rollback, 04 plus rollback, 04b plus
  rollback, and the 01 rollback only. The 01 migration itself was
  NOT copied: it contains the admin UID allowlist entry, so staging
  it would put the admin UID into the public GitHub repo. It is
  applied from the evidence dir in the SQL Editor (Phase 1 of the
  release sequence). A UID-free or parameterized version would need
  separate preparation if the repo is ever required to hold it.
- Lockfile verification: all 6 declared dependencies are present in
  package-lock.json with matching versions; `npm ci --dry-run`
  succeeds. Requirement recorded: installs must use `npm ci`
  (locked), never an unpinned install.
- Staged for release: 75 files, 25,681 insertions, 1,606 deletions,
  on branch main, base 21073ef, NOT committed. The 15 excluded
  working-data paths remain untracked and untouched. No commit was
  made. No push was made.

## 3. Point 3: migration dependencies: PASS

Evidence: task07-2026-12-04/point3-5/ (migrations, rollbacks,
SUPERSEDED-05.md, SUPERSEDED-02-v2.md, sequence-changes-task07.md,
backup-coverage-note.md, test-task07-point3-5.sh, 178 checks).

- Migration 02 v3 supersedes v2, which superseded v1. v1 and v2 must
  never be applied after v3. v3 drops the v2 unique index if it
  exists. The v2 dedupe bullet and the v2 duplicate cleanup step are
  deleted from the release sequence (see point 8).
- Migration 05 is split into 05A and 05B. 05A creates
  public.form_rate_limits and SECURITY DEFINER check_form_rate_limit
  with service-role-only permissions and restricts nothing; it may
  be applied any time before 05B, and applying it early is
  recommended. 05B drops the two public INSERT policies and revokes
  INSERT from anon on both tables; it is LAST, only after the Edge
  Functions are deployed with secrets, verified end to end, and the
  forms are switched and verified. Roll back 05B before 05A, never
  the other way round.
- Apply order: 01, 02 v3, 03, 04, 04b, 05A, then the Edge Functions
  deploy, the form-switch deploy, and 05B LAST.
- Isolated test (test-task07-point3-5.sh, throwaway PostgreSQL
  17.12 fixture, Task 04 schema plus master seed, baseline
  494/12/0/0/2, sequences 14/13/18): 178 PASS, 0 FAIL. Covered: the
  full apply sequence with per-step verification, the A to B, B to A,
  A to B sequence (three rows), the true duplicate (one row), the 12
  existing rows byte-identical, the v3 rollback and re-apply, the
  v3-over-v2 supersession (index removed), the dashboard integration
  (exactly one row per save), 05A (table, function, grants, policy
  count untouched, direct anon insert still succeeding, pg_dump
  backup coverage), 05B (policy count 12 to 10 live, 9 to 7 in the
  fixture, direct anon insert denied on both tables, service-role
  path still inserting), and the reverse-order rollback restoring the
  starting state.
- Backup coverage: a pg_dump of the fixture contains the new objects
  (form_rate_limits table, check_form_rate_limit function,
  trigger function and trigger, is_admin function) and restores
  them into a fresh database. No backup or restore procedure change
  is needed. The rate-limit rows need not be restored (ephemeral
  counters, self-healing); the table schema, the function, the RLS
  setting, and the grants must be restored, and are.

## 4. Point 4: form-switch implementation: PASS

Evidence: task07-2026-12-04/point4/task07-point4-notes.md and the
test logs in that dir.

- The two public forms now submit through the Supabase Edge
  Functions instead of inserting directly. No visual change, no
  layout change, no new visible field. The honeypot field stays
  hidden and the time-to-submit is still measured silently.
- Modified files: lib/public-forms.js (Edge Function client:
  edgeFunctionUrl, request-body builders, callEdgeFunction);
  lib/newsletter.js (saveSignup delegates to the newsletter-signup
  function; the direct insert and the localStorage fallback are
  REMOVED); components/NewsletterBox.jsx (passes honeypot and
  renderedAt); app/submit-a-tool/page.jsx (calls the submit-tool
  function; the direct insert and the localStorage fallback are
  REMOVED); supabase/functions/README.md (client-switch section
  records the switch as done); scripts/public-forms.test.mjs (29 to
  48 tests). The admin dashboard's direct inserts are a different
  path, out of scope, and untouched.
- Request shape: POST {SUPABASE_URL}/functions/v1/newsletter-signup
  or /submit-tool, Content-Type application/json, apikey and
  Authorization Bearer with the publishable anon key. Newsletter
  body: { email, source, honeypot, rendered_at }. Submission body:
  { name, url, category, notes, honeypot, rendered_at }; created_at,
  status, and reason are never sent.
- Response handling: 200 { ok: true } is success (also the duplicate
  email and rate-limited signup response, so the form shows one
  generic message); 400 shows the server validation message; 429
  shows "Too many attempts. Please try again later."; 404 shows
  "The form service is not available right now. Please try again
  later." (never a success, no direct database fallback); 500 or
  other shows the generic server message; a fetch failure shows the
  network message. On every failure the form keeps the user input.
  Nothing is ever written to localStorage and no direct database
  insert is attempted on any path.
- Deviations recorded: the design doc line "the localStorage
  fallback stays as it is today" is superseded by this task, which
  explicitly orders removal of any localStorage fallback that
  reports success. The functions README sentence "Do not make that
  switch before migration 05 is applied" is corrected to the
  release-sequence order (deploy functions, verify, switch, verify,
  then migration 05B).
- Tests: public-forms unit 48 pass, 0 fail (was 29); Deno Edge
  Functions unit 21 pass, 0 fail; isolated end-to-end 63 pass, 0
  fail (real entry files over HTTP against the mock PostgREST,
  driven through the real form client code: success, duplicate,
  invalid, over-length, privileged fields stripped, both rate
  limits, network failure, honeypot, too-fast, function unavailable
  404 and closed port, direct anon insert denied; final counts
  newsletter 6, submissions 12, tools 494, price_changes 12);
  real-browser test 20 pass, 0 fail (newsletter success, 404,
  network failure, submission success, submission 429; no
  localStorage key written in any case).

## 5. Point 5: v3 trigger fix: PASS

Evidence: task07-2026-12-04/point3-5/02-price-history-trigger-v3.sql
and its rollback, SUPERSEDED-02-v2.md, test-task07-point3-5.sh
(178 checks, see point 3).

- What changed from v2, and why: v2 used a unique index on
  (tool_slug, change_date, md5(normalised change_text)) plus a NOT
  EXISTS guard plus ON CONFLICT DO NOTHING. That design drops the
  third change in an A to B, B to A, A to B same-day sequence,
  because the third change text matches the first row of that day.
  v3 removes all three pieces: the index is dropped if it exists,
  the NOT EXISTS guard is gone, and the insert is a plain INSERT.
  Every genuine change now inserts one row, including a reversal and
  a repeat of an earlier change on the same day.
- Event identity is the row identity (the id identity column), not
  the change text. Two rows may legitimately carry the same tool,
  date, and text when the admin genuinely made the same change twice
  with a reversal in between; both are kept.
- Idempotency comes from the OLD/NEW comparison only: the trigger
  fires on an UPDATE where a tracked fact field actually changes
  (OLD IS DISTINCT FROM NEW, with NULL and '' treated as the same
  for text fields, paid_num compared numerically). A repeated
  identical request inserts nothing. No additional dedupe guard is
  added, deliberately: any guard that compares against rows from
  earlier statements on the same day is exactly what suppressed the
  third change in v2.
- Old-client duplicate behavior changes, by design: v3 has no
  backstop against an old dashboard tab inserting its own history
  row after the trigger row. That case is handled by the deployment
  window (the admin closes all old dashboard tabs before v3 is
  applied), not by the database. A duplicate from an old tab is
  detectable (same tool, date, and text, adjacent ids) and is a
  reporting matter, not data loss. No write freeze is needed beyond
  the closed-tabs step.
- Unchanged from v2: change_date is current_date (never
  last_checked); text fields compare with coalesce(value, '');
  values are JSON-quoted with to_jsonb; AFTER UPDATE only; no
  SECURITY DEFINER; no new grants; no history is deleted; the 12
  pre-existing rows are byte-identical.
- The coordinated dashboard change (saveToolFacts with no
  price_changes insert) ships in the same release, migration first,
  then code deploy. The trigger and the dashboard code roll back
  together.

## 6. Point 6: release pipeline: PASS

Pipeline script and documentation:
task07-2026-12-04/point6/release-pipeline.sh and RELEASE-PIPELINE.md.
Run log: point6/pipeline-run.log. All 12 stages passed; the pipeline
stops at the Stage 10 approval gate by design.

| Stage | Result |
|---|---|
| 1. Secret scanning | PASS (75 staged files, 0 blocking matches; admin UID in 0 staged files) |
| 2. Dependency installation (npm ci) | PASS (lockfile matches, 42 packages) |
| 3. Automated regression tests | PASS (753 pass, 0 fail) |
| 4. Migration compatibility tests (repo copies) | PASS (178 pass, 0 fail) |
| 5. Read-only live catalog dry-run | PASS (zero writes proved by before/after data snapshot) |
| 6. Validated sync in isolation | PASS (fixture fingerprints; stale value corrected; unreachable and no-env negative tests fail as required) |
| 7. Static production-style build in isolation | PASS (next build exit 0, 1,048 HTML files, 1051/1051 routes) |
| 8. Route and sitemap validation | PASS (1,045 URLs, no admin URL, 494 review, 494 alternatives, no duplicates, every URL has a built file) |
| 9. Browser smoke tests (isolated built site) | PASS (36 pass, 0 fail, 0 blocked) |
| 10. Deployment approval gate | RECORDED (pipeline stops here; two separate owner approvals required) |
| 11. Post-deployment verification checklist | DOCUMENTED (not executed; no deployment) |
| 12. Rollback procedure | DOCUMENTED (tested in isolation in stage 4) |

- Key finding (stage 6): the first post-release validated sync WILL
  rewrite tools.json by adopting website on all 494 tools (present
  in the database rows, absent from the repo catalog) and re-sorting
  rows by slug. Expected post-sync tools.json md5
  715e261c23f158fe182eda147ba1d901 (confirmed two ways: the rehearsal
  sync and an independent mapRow computation). meta.json stays
  35296c9556832d54efe3797ccf2d03a1. This is recorded as expected in
  the release sequence and the release checklist, so it is not
  mistaken for drift. The repo catalog itself was never touched by
  the pipeline run.
- Final integrity check: HEAD still 21073ef, staged set still 75
  files, catalog fingerprints unchanged, .env.local unchanged, no
  commit made. The dev server on port 3107 was left running.
- Known limitations: the fixture defines 9 policies, not the live
  12, so migration tests assert the delta of exactly 2 for 05B, not
  the live numbers; v3 has no server-side dedupe (closed-tabs step
  is the protection); the browser suites mock Supabase (a live
  sign-in and live RPC check are post-deployment items); the
  pipeline does not verify the Vercel dashboard settings.

## 7. Point 7: staging verification: PASS

Full summary: task07-2026-12-04/point7-9/staging-verification-summary.md.
No Vercel preview deployment was created. Staging is a local static
export served locally, with fixture data and an isolated PostgreSQL
17 database. No paid service and no additional external project was
needed. None is required.

- Staging build: PASS. Fresh isolated build (run-staging-build.sh):
  fixture export 494 rows, validated sync exit 0 with fingerprints
  715e261c23f158fe182eda147ba1d901 / 35296c9556832d54efe3797ccf2d03a1,
  unreachable and no-env negative tests fail as required, next build
  exit 0 with 1,048 HTML files, built-site check PASS (1,045 sitemap
  URLs, no admin URL). Served on port 3108, HTTP 200 for /, /admin/,
  /chatgpt-review/, /compare/chatgpt-vs-claude/, /sitemap.xml,
  /robots.txt. The workspace (300M) was removed after the checks; it
  is reproducible with run-staging-build.sh.
- Admin authorization: PASS. Staging DB: admin true, ordinary user
  false, anonymous false, never NULL, not a security definer,
  EXECUTE to anon and authenticated. Not-enabled denial verified at
  the DB level (function absent before 01) and in code (PGRST202
  returns the clean denial, no crash) and in the browser (D1/D2).
- Dashboard functionality: PASS. Browser smoke 36 of 36: 11
  statistics cards with fixture counts, search and filters, tool
  creation and editing forms, validation and error messages
  (re-verify without a source warns and is refused with no write).
- Transactional price history: PASS. Staging DB: A to B, B to A, A
  to B same-day sequence logs three rows; repeated identical update
  logs nothing; last_checked-only update logs nothing; exactly one
  row per genuine change, dated today, with old and new values;
  original 12 rows byte-identical.
- Publication evidence: PASS. 29 of 29 checks against the real
  staging sitemap: present marks Published with evidence; absent
  stays Pending Publication; unreachable stays Publication Unknown;
  exact slug match only; missing tool in the database errors and
  records nothing.
- Secure newsletter and submission forms: PASS. Edge Function path
  verified by the isolated suites (Deno 21, point 5 isolated 92,
  form-switch isolated 63, browser form-switch 20). In the staging
  database (05A applied, 05B NOT applied) the rate-limit RPC works
  for service_role, anon cannot call it, and a direct anon insert
  still succeeds, as expected before 05B.
- Database permissions: PASS. Staging DB 147 checks: backup_reader
  read-only (reads succeed, writes denied) with grants unchanged
  after every migration and after the full reverse rollback; anon
  and ordinary authenticated users restricted (anon cannot read
  site_settings at all, cannot write tools; ordinary user cannot
  write tools); admin allowed (update succeeds and logs exactly one
  history row). 05B NOT applied in staging, as required.
- Mobile responsiveness: PASS. Browser smoke at 320/390/768/1440:
  0px overflow at every width, tables scroll inside their wraps.
- Public catalog rendering: PASS. Spot checks 31 of 31: homepage,
  review, compare (32 pairs), Best-for, price-change feed all
  render the fixture catalog.
- SEO metadata: PASS with one noted pre-existing gap. Titles and
  descriptions present everywhere; canonicals present and correct
  on review and compare pages; canonicals ABSENT on the homepage
  and section pages, which is pre-existing production behavior (only
  review and compare code sets alternates.canonical) and matches
  the live code. Recorded as a follow-up for the owner, not fixed
  here. robots.txt and sitemap correct (1,045 URLs, no admin URL,
  no duplicates).
- Existing URLs: PASS. All 20 sampled live URLs have a built file,
  and every one of the 1,045 sitemap URLs has a built file; HTTP 200
  confirmed from the served staging build.
- Staging totals: DB checks 147 PASS, spot checks 31 PASS,
  publication and admin-access checks 29 PASS, browser smoke 36
  PASS. 0 FAIL, 0 BLOCKED across all staging checks.

## 8. Point 8: production release plan: PASS

Updated file:
~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task05b-corrections-2026-12-04/release-sequence.md
(495 lines; 0 em dashes).
Updated sections are marked with the date (4 December 2026) and what
changed. The ten exact edits from
task07-2026-12-04/point3-5/sequence-changes-task07.md are applied
(edits 1 to 9; edit 10 does not apply to this file because it has no
blocked-items list, and that is recorded in the file header note;
the blocked items live in this report instead, naming v3, 05A, and
05B). In addition, the update adds the form-switch step (now written,
Task 07 point 4) and the dynamic baseline.

What the updated sequence now contains:

- Fresh verified pre-release backup: a complete pg_dump backup
  taken immediately before the release, verified before any
  migration, with its encrypted Drive copy approved. The backup ID,
  the verification result, and the Drive approval are recorded as
  preconditions. No data write starts without all three.
- Dynamic database baseline: the baseline is taken live at release
  time, not from a fixed snapshot. The sequence gives the exact
  read-only queries (counts, sequences, policy names, backup_reader
  grants, price-history md5) and states the recorded release-time
  values are the expected values for the rest of the release.
- Fixed values are baselines for the pre-release check only, never
  permanent acceptance criteria: the old fixed values (12 policies,
  494/12/0/0/2, sequences 14/13/18) are recorded as the values as of
  4 December 2026. If the release-time values differ and the change
  is explained, the new values become the expected values. This is
  recorded explicitly in sections 2, 2b, and 9.
- is_admin migration (01) before dashboard deployment: the RPC must
  be verified to return true for the admin (sign in and run SELECT
  public.is_admin()) before the dashboard code is deployed, with the
  lockout risk stated: deploying the code first locks the admin out
  with the clean "not enabled" denial.
- Safe price-history trigger and dashboard transition: v3 and the
  dashboard code ship together, with the closed-tabs
  maintenance-window step (tabs closed BEFORE v3 is applied, not
  just before the deploy), the OLD/NEW idempotency, and the rollback
  rolling both halves back together.
- Public-form constraints (03), published columns and evidence (04
  then 04b), rate-limit infrastructure (05A, may be applied early),
  Edge Functions (deploy with secrets, then verify), website form
  switch (the point 4 code, written and tested in isolation), final
  direct-insert restrictions (05B, LAST, only after the functions
  are deployed and verified and the forms are switched and verified).
- Post-release verification: the checks to run after each stage and
  at the end (live catalog, admin login, dashboard, exactly-one
  price-history row, Edge Function form responses, backup schedules
  still enabled, backup_reader grants unchanged).
- backup_reader and backup schedules protected: the sequence
  verifies backup_reader grants and the three backup crons after
  each migration, and does not alter them.
- Each production execution stage requires separate approval: the
  approval gate per stage is recorded in section 2c and at the head
  of every phase (Phases 0, 1, 2, 3, 4, 5, 6a, 6, 7, 8). The owner
  approves each stage separately; no stage runs on a blanket
  approval.
- Expected post-release catalog change: the first post-release
  validated sync will rewrite tools.json by adopting website on all
  494 tools (expected post-sync md5
  715e261c23f158fe182eda147ba1d901). Stated explicitly in Phase 3 and
  Phase 9 so it is not mistaken for drift.

## 9. Point 9: deliverables and regression re-run: PASS

### Deliverables (all local only, never uploaded to GitHub)

- docs/PHASE-1-TASK-07-SAFE-DEPLOYMENT-PIPELINE.md (this file).
- docs/DEPLOYMENT-GUIDE.md (owner-facing guide: how to run the
  pipeline, approve each stage, deploy, verify, roll back).
- docs/RELEASE-CHECKLIST.md (per-stage checklist with the approval
  gate for each production execution stage).
- Updated release-sequence.md (in the corrections evidence dir, 495
  lines; see point 8).
- Staging evidence: task07-2026-12-04/point7-9/ (staging build and
  check scripts and logs, staging DB checks, spot checks,
  publication checks, browser smoke results and 16 screenshots,
  regression re-run logs, prior-logs backups).

The three new docs are untracked files in docs/, NOT staged: the
staged release set stays at 75 files (see point 2), and staging
these docs is a separate owner decision.

### Regression re-run (all suites, sequential, 4 December 2026)

Runner: task07-2026-12-04/point7-9/run-regression-rerun.sh.
Log: point7-9/regression-rerun.log, plus one log per suite.
The dev server on port 3107 was already running and was used for
the browser suite. Total: 753 pass, 0 fail. It matches the point 6
total (753) exactly; no difference to explain.

| Suite | Command | Pass | Fail |
|---|---|---|---|
| backup | node --test scripts/backup.test.mjs | 19 | 0 |
| backup-06b | node --test scripts/backup-06b.test.mjs | 17 | 0 |
| backup-06c | node --test scripts/backup-06c.test.mjs | 10 | 0 |
| backup-pgdump | node --test scripts/backup-pgdump.test.mjs | 19 | 0 |
| sync | node --test scripts/sync.test.mjs | 54 | 0 |
| admin-dashboard | node --test scripts/admin-dashboard.test.mjs | 119 | 0 |
| public-forms | node --test scripts/public-forms.test.mjs | 48 | 0 |
| Deno Edge Functions unit | deno test supabase/functions/_shared/public-forms-server.test.ts | 21 | 0 |
| point 2-3 integration | corrections point2-3/test-point2-3-integration.sh | 77 | 0 |
| point 5 isolated | corrections point5/run-isolated-point5-test.sh | 92 | 0 |
| point 3-5 sequence | task07 point3-5/test-task07-point3-5.sh | 178 | 0 |
| form-switch isolated | task07 point4/run-isolated-form-switch-test.sh | 63 | 0 |
| browser (point 1 suite) | node scripts/browser-admin-05b-point1-test.mjs (dev server 3107) | 36 | 0 |
| TOTAL | | 753 | 0 |

One incident during the re-run, environment, not code: the first
attempt's runner mis-parsed the node --test summary lines (it
looked for "# pass N" while node prints the summary as "pass N"),
so it reported pass=0 for suites that had actually passed. The run
was stopped, the parser was fixed and verified against the saved
logs, and the full run was restarted from the beginning. The final
run above is complete and clean. The logs the shell scripts
overwrite in other evidence dirs were backed up to
point7-9/prior-logs/ before the run.

## Modified files

All under ~/workspace/theaifact-site/ unless noted. No production
file was changed. Everything is local only until it is deployed.

Task 07 points 1 and 2 (staged, 75 files total, NOT committed):

- .gitignore (added .pgpass, *.pem, *.key, *.dump).
- supabase/migrations/ (new, 14 files): 01-is-admin-function-rollback.sql
  (rollback only; the 01 migration stays out of the repo because it
  contains the admin UID), 02-price-history-trigger-v3.sql and
  -rollback.sql, 03-public-form-validation.sql and -rollback.sql,
  04-submission-published-columns.sql and -rollback.sql,
  04b-submission-published-evidence.sql and -rollback.sql,
  05A-rate-limit-infrastructure.sql and -rollback.sql,
  05B-restrict-public-inserts.sql and -rollback.sql, README.md.
- The remaining staged files are the Task 05, 05B, and corrections
  work (dashboard, sync hardening, CSS fix, Edge Functions, tests,
  docs), staged as recorded in the point 1-2 audit report.

Task 07 point 4 (form switch, in the working tree, part of the
staged set):

- lib/public-forms.js, lib/newsletter.js,
  components/NewsletterBox.jsx, app/submit-a-tool/page.jsx,
  supabase/functions/README.md, scripts/public-forms.test.mjs.

Task 07 points 7, 8, and 9 (this task; new files, NOT staged):

- docs/PHASE-1-TASK-07-SAFE-DEPLOYMENT-PIPELINE.md (this file).
- docs/DEPLOYMENT-GUIDE.md.
- docs/RELEASE-CHECKLIST.md.
- Updated release-sequence.md in the corrections evidence dir
  (~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task05b-corrections-2026-12-04/release-sequence.md,
  495 lines).
- Evidence dir task07-2026-12-04/point7-9/ (staging scripts and
  logs, regression re-run logs, prior-logs backups, browser smoke
  results and screenshots).

## Remaining production blockers

Nothing below has been applied or deployed. Each item needs the
owner's separate approval, naming the stage.

1. Pre-release backup (Phase 0). BLOCKED on approval and on the
   backup itself: a fresh complete pg_dump backup, verified, with
   its encrypted Drive copy approved, plus the release-time baseline
   re-derived. No migration runs without it.
2. is_admin migration (01). BLOCKED on approval. Until it is
   applied and verified (RPC returns true for the admin), the new
   dashboard code shows the clean "not enabled" denial live. Do NOT
   deploy the dashboard before this migration is applied, or the
   admin will be locked out.
3. Price-history trigger migration v3 (02). BLOCKED on approval. It
   must ship in the same release as the coordinated dashboard
   change, migration first, then code deploy, with all old dashboard
   tabs closed before v3 is applied. Do not apply v1 or v2.
4. Public-form-validation migration (03). BLOCKED on approval. The
   pre-check queries in the migration header must run before
   applying to production.
5. Published-columns migration (04) plus evidence migration (04b).
   BLOCKED on approval. 04b only after 04. Until both are applied,
   Mark published fails live and no submission can be marked
   published.
6. Rate-limit infrastructure migration (05A). BLOCKED on approval;
   may be applied early, any time before 05B.
7. Site deploy carrying the corrections (dashboard, sync hardening,
   CSS fix, form switch). BLOCKED on approval. Deploy only after 01
   is applied and verified, and after 02 v3 is applied.
8. Edge Functions deploy with secrets (newsletter-signup,
   submit-tool). BLOCKED on approval. Deploy and verify end to end
   before the form switch is deployed.
9. Form-switch deploy (Phase 7). BLOCKED on approval. The code is
   written and tested (63 isolated, 20 browser); it still needs a
   live deploy and live verification before 05B.
10. Insert-restriction migration (05B). BLOCKED on approval, and
    only after the functions are deployed, verified, and the forms
    are switched and verified. Applying it earlier breaks both
    public forms.
11. Live browser sign-in and live RPC. BLOCKED (mocked only in the
    browser tests; the real sign-in was verified end to end in Task
    04). A live check after the migrations are applied is still
    needed before the dashboard is called verified live.
12. Live Edge Functions end-to-end verification. BLOCKED (functions
    not deployed, forms not switched live).
13. Canonicals on the homepage and section pages. NOTED, not a
    blocker: the staging build matches the live code (canonicals
    only on review and compare pages). Adding them is a separate
    production code change needing its own approval; it is not part
    of this release.

## Acceptance checks

### Point 1: audit

- Git state verified by direct commands (HEAD, remote, branch,
  status, lockfile): PASS
- Vercel project configuration recorded (auto-deploys main only):
  PASS
- Build commands and environment variables recorded: PASS
- Prebuild validated sync understood and recorded: PASS
- Static export confirmed: PASS
- Existing deployment and rollback procedures recorded: PASS
- Accidental production deployment guard stated: PASS
- No CI workflow exists (gap recorded, not created): PASS

### Point 2: release branch

- Release branch created at base 21073ef, working tree undisturbed:
  PASS
- Branch NOT pushed: PASS
- .gitignore gap found and fixed: PASS
- Secret scan clean (admin UID in 0 staged files): PASS
- Migration 01 withheld from the repo, rollback only staged: PASS
- Lockfile verified, npm ci required: PASS
- 75 files staged, NOT committed: PASS
- No commit, no push, no deploy, no migration applied: PASS

### Point 3: migration dependencies

- 02 v3 supersedes v2 and v1, v1/v2 never applied after v3: PASS
- 05 split into 05A (restricts nothing) and 05B (LAST): PASS
- Apply order 01, v3, 03, 04, 04b, 05A, functions, form switch,
  05B: PASS
- Isolated sequence test 178 of 178: PASS
- pg_dump backup coverage of the new objects: PASS
- Rollback in reverse order restores the starting state: PASS

### Point 4: form switch

- Both forms call the Edge Functions, no direct insert: PASS
- localStorage fallback removed from both forms: PASS
- Request and response handling exact per the design: PASS
- Privileged fields never sent: PASS
- Public-forms unit 48 of 48: PASS
- Isolated end-to-end 63 of 63: PASS
- Browser 20 of 20: PASS
- Functions NOT deployed, migration 05B NOT applied: PASS

### Point 5: v3 trigger

- Same-day reversal sequence keeps all three rows: PASS
- Repeated identical request inserts nothing: PASS
- Exactly one row per genuine change: PASS
- Original 12 rows byte-identical: PASS
- Rollback and re-apply tested: PASS
- v3-over-v2 supersession (index removed): PASS
- Trigger NOT applied to production: PASS

### Point 6: pipeline

- All 12 stages pass, stops at the approval gate: PASS
- Regression 753 of 753 in the pipeline run: PASS
- Migration compatibility 178 of 178 (repo copies): PASS
- Read-only dry-run, zero writes proved: PASS
- Isolated validated sync produces the fixture catalog: PASS
- Isolated build 1,048 HTML files: PASS
- Sitemap 1,045 URLs, no admin URL: PASS
- Browser smoke 36 of 36 on the built site: PASS
- No commit, no push, no deploy, no production migration: PASS
- Expected post-sync tools.json fingerprint recorded: PASS

### Point 7: staging

- Isolated staging environment prepared (local static export,
  fixture data, isolated database; no Vercel preview): PASS
- Admin authorization (RPC path, not-enabled denial): PASS
- Dashboard functionality (11 cards, search, filters, create/edit,
  validation): PASS
- Transactional price history (A-B-A-B, exactly one row): PASS
- Publication evidence (present/absent/unreachable): PASS
- Secure forms (Edge Function path, rate limits, honeypot,
  privileged fields stripped): PASS
- Database permissions (backup_reader read-only, anon/auth
  restricted, admin allowed; 05B NOT applied): PASS
- Mobile responsiveness (320/390/768/1440, 0px overflow): PASS
- Public catalog rendering (homepage, review, compare, Best-for,
  price-change feed): PASS
- SEO metadata (titles, descriptions, canonicals, sitemap 1,045,
  robots): PASS (canonical gap on homepage/section pages noted, see
  point 7)
- Existing URLs (20 sampled live URLs, all 1,045 sitemap URLs):
  PASS
- No paid service or external project needed for staging: PASS

### Point 8: release plan

- Ten edits from sequence-changes-task07.md applied (1 to 9; 10
  recorded as not applicable to this file): PASS
- Fresh verified pre-release backup plus Drive approval as
  preconditions: PASS
- Dynamic database baseline with exact queries: PASS
- Fixed counts are pre-release baselines only, never permanent
  criteria: PASS
- is_admin before dashboard deploy, with lockout check: PASS
- v3 and dashboard transition (closed-tabs window, OLD/NEW
  idempotency, rollback together): PASS
- 03, 04 then 04b, 05A, Edge Functions, form switch, 05B LAST:
  PASS
- Post-release verification after each stage and at the end: PASS
- backup_reader and backup schedules protected: PASS
- Separate approval gate per production stage: PASS
- Expected post-release catalog change stated (post-sync md5): PASS
- Original content preserved, updated sections marked with the
  date: PASS

### Point 9: deliverables

- Task 07 report created (this file): PASS
- Deployment guide created: PASS
- Release checklist created: PASS
- release-sequence.md updated (495 lines): PASS
- Regression re-run 753 of 753, matching the point 6 total: PASS
- No em dashes, no admin UID, no credential value in any report,
  doc, or evidence file: PASS
- No commit, no push, no deploy, no production migration, no
  production build against the live database: PASS
- Backup schedules unchanged, catalog fingerprints unchanged,
  backup_reader protected: PASS

## Restrictions honored (Task 07, points 7 to 9)

No production database migration was applied. No production build
was run against the live database. Nothing was pushed to GitHub.
Nothing was deployed to Vercel, and no Vercel preview deployment
was created. No production role, policy, or grant was changed. No
backup schedule was modified or deactivated. No commit was made.
The staged release set is still 75 files on branch main at HEAD
21073ef. The catalog files are unchanged (tools.json
c1ecc4069158ab81a62aa1387ad921c9, meta.json
35296c9556832d54efe3797ccf2d03a1; .env.local unchanged, 600, 119
bytes, md5 4d560a4d43d1e02965f5d1ef1dea4e45). No new paid service was
used. No real email was sent. No password, API key, or encryption
key value was printed, logged, or returned. No em dash appears in
any file written in this task. No admin UID appears in any report,
doc, or evidence file. The dev server on port 3107 was already
running before this task and was left running; the staging static
server on port 3108 was stopped after the checks.

## Evidence locations

- Task 07 points 1 and 2:
  ~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task07-2026-12-04/point1-2/
- Task 07 points 3 and 5:
  ~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task07-2026-12-04/point3-5/
- Task 07 point 4:
  ~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task07-2026-12-04/point4/
- Task 07 point 6:
  ~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task07-2026-12-04/point6/
- Task 07 points 7, 8, and 9:
  ~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task07-2026-12-04/point7-9/
- Updated release sequence:
  ~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task05b-corrections-2026-12-04/release-sequence.md
- This report, the deployment guide, and the release checklist:
  ~/workspace/theaifact-site/docs/
