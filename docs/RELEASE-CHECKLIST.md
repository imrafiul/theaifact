# theaifact.com Release Checklist

Date: 4 December 2026. Task 07, Point 9. Revised 4 December 2026,
Task 08.0 Point 2 (new 11-stage order, catalog-write freeze, new
rollback locations).
Status: PREPARED ONLY. Nothing here has been run against production.
Each production execution stage has its own checkbox, the
verification to run, and the approval required. The owner approves
each stage separately, naming the stage; no stage runs on a blanket
approval. If any check fails, stop and go to Rollback (last section).
Do not skip a check.

Release contents: dashboard corrections, sync hardening, CSS fix,
Edge Functions, form switch (already in the release candidate, so
it deploys with the site in Stage 8). Migrations in order:
Stage 2 migrations 01 and 00, Stage 3 migration 03, Stage 4
migrations 04 and 04b, Stage 5 migration 05A, Stage 6 Edge
Functions deploy, Stage 7 maintenance window (freeze on),
Stage 8 migration 02 v3 and website deploy, Stage 9 dashboard
and forms verification, Stage 10 migration 05B LAST, Stage 11
final acceptance. Rollback files live in
supabase/migrations-rollback/. Full detail:
docs/DEPLOYMENT-GUIDE.md and the release sequence at
~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task05b-corrections-2026-12-04/release-sequence.md.

## Pre-release: pipeline (local only, no approval needed to run)

- [ ] Pipeline run: `bash release-pipeline.sh` in the point6 evidence
  dir. Verification: stages 1 to 9 pass (secret scan, npm ci, 753
  regression tests, 178 migration compatibility tests, read-only
  dry-run with zero writes, isolated validated sync, isolated build
  of 1,048 HTML files, sitemap 1,045 URLs with no admin URL, browser
  smoke 36 pass), stage 10 approval gate recorded. Approval: none
  needed to run it; it deploys nothing.

## Stage 1. Pre-release backup

- [ ] Fresh complete pg_dump backup taken immediately before this
  release and verified. Verification: the backup verifies and
  restores in the isolated check. Record: backup ID, verification
  result. Approval: owner approves Stage 1, naming the backup ID.
- [ ] Encrypted Drive copy confirmed and approved. Verification: the
  copy is in Drive and approved by the owner. Approval: same Stage 1
  approval.
- [ ] Live baseline re-derived with the read-only queries in the
  release sequence (section 2b) and recorded. Verification: counts,
  sequences, policy names, backup_reader grants, price-history md5.
  The recorded values are the expected values for the rest of the
  release. Approval: same Stage 1 approval.
- [ ] Catalog fingerprints unchanged (tools.json
  c1ecc4069158ab81a62aa1387ad921c9, meta.json
  35296c9556832d54efe3797ccf2d03a1). Verification: md5sum.
  Approval: same Stage 1 approval.
- [ ] The three backup schedules enabled and unchanged
  (theaifact-daily-backup 04:00, theaifact-daily-backup-check 05:00,
  theaifact-weekly-drive-upload Sunday 09:00, Asia/Dhaka).
  Verification: scheduler list. Approval: same Stage 1 approval.

## Stage 2. Migrations 01 is_admin and 00 freeze infrastructure

- [ ] Migration 01 applied: task05b-2026-12-04/01-is-admin-function.sql
  in the SQL Editor (from the evidence dir, NOT from the repo).
  Verification: the function exists; it returns true for the admin,
  false for an ordinary user, false for anonymous; not a security
  definer function; EXECUTE to anon and authenticated only; policies
  still 12; backup_reader grants unchanged; counts unchanged.
  Approval: owner approves Stage 2, naming migrations 01 and 00.
- [ ] Lockout check: sign in as the admin and run
  SELECT public.is_admin(); it must return true. Do NOT deploy the
  dashboard code until this passes. Approval: same Stage 2 approval.
- [ ] Freeze infrastructure 00 applied:
  task08-2026-12-04/point2/00-catalog-write-freeze.sql in the SQL
  Editor (from the evidence dir, NOT from the repo). Verification:
  site_settings holds catalog_write_freeze with value 'off'; the
  trigger catalog_write_freeze_trigger exists; the function
  catalog_write_freeze_guard exists; a normal catalog write still
  succeeds. Approval: same Stage 2 approval.

## Stage 3. Migration 03, public form validation

- [ ] Pre-check queries in the migration header run first (no
  existing row violates the new constraints). Verification: the
  queries return no violations. Approval: owner approves Stage 3,
  naming migration 03.
- [ ] Migration applied:
  task05b-2026-12-04/03-public-form-validation.sql. Verification:
  all 8 CHECK constraints exist; an invalid email, an empty name,
  or a future created_at is denied; a normal insert succeeds;
  policies still 12; backup_reader grants unchanged. Approval: same
  Stage 3 approval.

## Stage 4. Migrations 04 and 04b, published columns and evidence

- [ ] Migration 04 applied first, then 04b. Verification:
  published_slug, published_at, and published_evidence exist; the
  three CHECK constraints exist; a public insert cannot fake a
  published marker; an approved submission can be marked published
  with evidence; policies still 12; backup_reader grants unchanged.
  Approval: owner approves Stage 4, naming migrations 04 and 04b.

## Stage 5. Migration 05A, rate-limit infrastructure

- [ ] Migration applied: point3-5/05A-rate-limit-infrastructure.sql
  (may also be applied early, with stages 2 to 4). Verification:
  form_rate_limits exists with RLS enabled; check_form_rate_limit
  exists, is SECURITY DEFINER, EXECUTE only to service_role; the
  two public INSERT policies still exist (policy count still 12);
  anon INSERT still granted on both tables; a direct anon insert
  still succeeds. Approval: owner approves Stage 5, naming
  migration 05A.

## Stage 6. Edge Functions deploy and verify

- [ ] Functions deployed with secrets (SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY, optional FORM_RATE_LIMIT_SALT), per
  supabase/functions/README.md. Verification: the functions are
  listed as deployed. Approval: owner approves Stage 6, naming the
  Edge Functions deploy.
- [ ] End-to-end verification, in order: valid signup, duplicate
  signup (same generic success), invalid email (400), honeypot
  (generic success, no row), too-fast submit (generic success, no
  row), valid submission, approved-status bypass attempt (row stored
  pending, no status or reason), rate limits. Verification: each
  case passes. Approval: same Stage 6 approval.
- [ ] This stage ran BEFORE the Stage 8 website deploy, because the
  deployed site carries the switched forms. Approval: same Stage 6
  approval.

## Stage 7. Maintenance window (freeze on)

- [ ] All old dashboard tabs closed. Verification: the admin confirms
  every tab is closed. Approval: owner approves Stage 7, naming the
  maintenance window and the freeze.
- [ ] Freeze baseline taken and recorded: price_changes count and
  max id, tools last_checked fingerprint, tools count, sync lock
  and journal state (no lock, no unfinished journal entry).
  Verification: the values are recorded. Approval: same Stage 7
  approval.
- [ ] v3 test-apply in a transaction, then rolled back, BEFORE the
  flag is switched on. Verification: the test update logs exactly
  one row dated today; A to B, B to A, A to B logs three rows; a
  repeated identical update logs no second row; after rollback the
  trigger and function are gone and the test rows are gone; the
  baseline re-confirmed unchanged. Approval: same Stage 7 approval.
- [ ] No sync run in progress and the window is clear of the 04:00
  backup and the 05:00 health check. Verification: no lock file,
  no unfinished journal entry. Approval: same Stage 7 approval.
- [ ] Freeze flag switched on in the SQL Editor and read back 'on'.
  Verification: select returns 'on'. Approval: same Stage 7
  approval.
- [ ] Guard proof: a tools update inside a transaction raises the
  freeze error and is rolled back. Verification: the freeze error
  text is seen. Approval: same Stage 7 approval.

## Stage 8. Migration 02 v3 and website deployment

- [ ] Pre-apply check: the price-change rows are intact (count from
  the Stage 1 baseline). No duplicate cleanup: if duplicates are
  found, report them and get approval before deleting anything.
  Approval: owner approves Stage 8, naming migration 02 v3 and the
  website deploy.
- [ ] Migration applied: point3-5/02-price-history-trigger-v3.sql.
  Verification: one trigger, one function, NO dedupe index,
  price_changes count unchanged, policies still 12, backup_reader
  grants unchanged. Never apply v1 or v2 after v3. Approval: same
  Stage 8 approval.
- [ ] Site deployed: push the release branch to GitHub main; Vercel
  builds from the repo; the prebuild validated sync passes.
  Verification: the build is Ready and promoted. Approval: same
  Stage 8 approval.
- [ ] Dashboard loads (not the "not enabled" denial). Verification:
  sign in as the admin and confirm the dashboard loads with the
  correct counts. Approval: same Stage 8 approval.
- [ ] Browser checks at 320/390/768/1440 pass with no page overflow.
  Verification: the browser suite result. Approval: same Stage 8
  approval.
- [ ] Catalog fingerprints: tools.json is the EXPECTED post-sync
  value 715e261c23f158fe182eda147ba1d901 (the first validated sync
  adopts website on all 494 tools); meta.json unchanged
  35296c9556832d54efe3797ccf2d03a1. Any other change is drift.
  Verification: md5sum. Approval: same Stage 8 approval.
- [ ] Freeze switched OFF at the end of the stage, only after the
  new code is verified live, and the freeze verification re-run
  (counts and fingerprints match the Stage 7 baseline, so no
  catalog write happened during the window). Verification: flag
  reads 'off'; baseline values identical. Approval: same Stage 8
  approval.

## Stage 9. Verify the dashboard and the switched public forms

- [ ] One test edit logs exactly one history row dated today with
  the old and new values; the undo logs exactly one more row.
  Verification: check price_changes for the tool. Approval: owner
  approves Stage 9, naming the dashboard and forms verification.
- [ ] Duplicate check confirms zero rows (no duplicate cleanup is
  run for v3). Verification: the duplicate query returns zero.
  Approval: same Stage 9 approval.
- [ ] Both forms work through the endpoints (valid signup, duplicate
  signup with the identical generic success, valid submission stored
  pending). No localStorage fallback: a failed request shows an
  error and keeps the input. Approval: same Stage 9 approval.
- [ ] Freeze verification re-confirmed: no catalog write happened
  during the window. Approval: same Stage 9 approval.

## Stage 10. Migration 05B, restrict public inserts (LAST)

- [ ] Preconditions all true: 05A applied; functions deployed with
  secrets; functions verified end to end; forms switched and
  verified. Verification: each precondition is checked off above.
  Approval: owner approves Stage 10, naming migration 05B.
- [ ] Migration applied: point3-5/05B-restrict-public-inserts.sql.
  Verification: the two public INSERT policies are gone (policy
  count now 10, not 12); anon INSERT revoked on both tables; a
  direct anon insert is denied; the functions still insert; the
  dashboard can still read and delete subscribers and approve
  submissions; the 03 CHECK constraints still validate service_role
  inserts; backup_reader grants unchanged. Approval: same Stage 10
  approval.

## Stage 11. Final production acceptance

- [ ] Catalog fingerprints: tools.json
  715e261c23f158fe182eda147ba1d901, meta.json
  35296c9556832d54efe3797ccf2d03a1. Any other change is drift.
- [ ] Live counts match the Stage 1 baseline; the 12 original
  price-change rows are byte-identical; no duplicate cleanup was
  run for v3.
- [ ] backup_reader retains SELECT only on all five tables and
  SELECT only on all three sequences; no USAGE, no UPDATE.
- [ ] Policies: 10 after Stage 10 (12 before it); the two dropped
  policies are the public INSERT policies, and only those.
- [ ] The three backup schedules are enabled and unchanged.
- [ ] The dashboard is verified live (admin sign-in, statistics, a
  test edit with exactly one history row, a Mark published flow with
  evidence, newsletter and submission forms through the endpoints).
- [ ] The freeze flag reads 'off' and the guard trigger is still in
  place for the next release (or, if the freeze infrastructure was
  rolled back, that is recorded with the reason).
- [ ] The release is recorded in the evidence dir before any further
  release attempt.
- [ ] Approval: owner approves Stage 11, naming final acceptance.

## Rollback (reverse order)

Rollback files are in supabase/migrations-rollback/, except the 00
freeze rollback, which is in the Task 08.0 Point 2 evidence dir.
If the Stage 8 v3 migration or the website deploy is rolled back,
lift the freeze FIRST, then roll back.

- [ ] Freeze lifted first (flag switched to 'off', freeze
  verification re-run).
- [ ] 05B rolled back first
  (supabase/migrations-rollback/05B-restrict-public-inserts-rollback.sql).
  Never roll back 05A while 05B is still in place.
- [ ] 05A rolled back
  (supabase/migrations-rollback/05A-rate-limit-infrastructure-rollback.sql).
- [ ] 04b rolled back, then 04.
- [ ] 03 rolled back (all 8 CHECK constraints removed).
- [ ] 02 v3 rolled back AND the old dashboard code restored, both
  halves together
  (supabase/migrations-rollback/02-price-history-trigger-v3-rollback.sql).
- [ ] 01 rolled back ONLY after the old dashboard code is restored
  (supabase/migrations-rollback/01-is-admin-function-rollback.sql).
- [ ] 00 freeze infrastructure rolled back only as a coordinated
  step, if it must come out
  (task08-2026-12-04/point2/00-catalog-write-freeze-rollback.sql).
- [ ] Previous dashboard code restored and previous Vercel deployment
  re-promoted.
- [ ] A write attempted during the freeze needs no replay: it failed
  cleanly, nothing was queued. The admin re-enters any such edit by
  hand after the rollback.
- [ ] After rollback: policy count back to 12, anon INSERT granted
  again, trigger and function gone, dedupe index still gone,
  is_admin gone, counts unchanged, backup_reader grants unchanged,
  three backup schedules still enabled. Record the rollback and the
  reason in the evidence dir.
