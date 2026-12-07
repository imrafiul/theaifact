# theaifact.com Deployment Guide

Date: 4 December 2026. Task 07, Point 9. Revised 4 December 2026,
Task 08.0 Point 2 (new 11-stage order, catalog-write freeze, new
rollback locations).
Status: PREPARED ONLY. Nothing in this guide has been run against
production. Every production step needs your separate approval first.

This guide is for the owner. It tells you how to run the release
pipeline, how to approve each stage, how to deploy, how to verify,
and how to roll back. Short and simple where possible. The exact
commands are given. The full detail lives in
docs/PHASE-1-TASK-07-SAFE-DEPLOYMENT-PIPELINE.md and in the release
sequence at
~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task05b-corrections-2026-12-04/release-sequence.md.

## What this release contains

- The dashboard corrections (admin check by RPC, verification dates,
  price history by trigger, published-with-evidence, the CSS fix).
- The sync hardening (exact-match approvals, crash recovery journal,
  lock only replaced when its pid is dead).
- Two Edge Functions (newsletter-signup, submit-tool) and the
  form switch (both public forms call the functions; no direct
  insert and no localStorage fallback anywhere on the form path).
  The form switch is already in the release candidate, so it
  deploys WITH the site in Stage 8; there is no separate
  form-switch deploy any more.
- Migrations, in order: Stage 2 migration 01 is_admin plus the
  freeze infrastructure 00, Stage 3 migration 03 public form
  validation, Stage 4 migrations 04 and 04b published columns and
  evidence, Stage 5 migration 05A rate-limit infrastructure,
  Stage 6 Edge Functions deploy, Stage 7 maintenance window
  (freeze on), Stage 8 migration 02 v3 price-history trigger with
  the website deploy, Stage 9 dashboard and forms verification,
  Stage 10 migration 05B restrict public inserts (LAST), Stage 11
  final acceptance.
- Rollback files live in supabase/migrations-rollback/, NOT in
  supabase/migrations/. The forward directory holds forward
  migrations only.

## Rule 0: approvals

Every production stage needs its own approval from you, naming the
stage. An approval for one stage never covers the next. The stages
are: Stage 1 pre-release backup, Stage 2 migrations 01 and 00,
Stage 3 migration 03, Stage 4 migrations 04 and 04b, Stage 5
migration 05A, Stage 6 Edge Functions deploy, Stage 7 maintenance
window (freeze on), Stage 8 migration 02 v3 and website deploy,
Stage 9 dashboard and forms verification, Stage 10 migration 05B,
Stage 11 final acceptance. If any stage fails, stop and roll back.
Do not skip a check.

## Rule 1: never deploy the dashboard before migration 01

The new dashboard code calls the is_admin check. Until migration 01
is applied and verified, that check fails and the dashboard denies
access. Deploying the code first locks you out. Apply 01 first,
verify it returns true for you, then deploy.

## Rule 2: never deploy the site before the Edge Functions are live

The deployed site carries the switched forms, and the forms call
the Edge Functions with no direct-insert fallback. Deploying the
site first breaks both public forms. Deploy and verify the
functions in Stage 6, then deploy the site in Stage 8.

## Rule 3: the catalog-write freeze protects the v3 window

The v3 trigger has no dedupe index. An old dashboard tab that saves
after v3 is applied would write a duplicate history row next to the
trigger row. Closing tabs alone cannot stop an old tab, a second
browser, a script, or the SQL Editor. Stage 7 switches on the
database freeze: a flag in site_settings plus a guard trigger on
public.tools that refuses every catalog write while the flag is
'on'. The freeze stays on through the v3 migration and the website
deploy, and is switched off only after the new code is verified
live. A blocked write fails cleanly with a clear message; nothing
is silently dropped and nothing is queued. The full design, the
enable and disable steps, and the verification are in the release
sequence, Stage 7.

## How to run the pipeline (local check, before any approval)

The pipeline runs locally only. It commits nothing, pushes nothing,
deploys nothing, and applies no migration to production. It stops at
the approval gate by design.

```bash
cd ~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task07-2026-12-04/point6
bash release-pipeline.sh
```

What it does, in order:

1. Secret scan of the staged files (the admin UID must appear in
   zero staged files).
2. Locked install (`npm ci`).
3. All regression suites, sequential (753 tests, 753 pass, 0 fail).
4. Migration compatibility tests on the isolated fixture (178 pass).
5. Read-only live catalog dry-run (writes nothing).
6. Validated sync in an isolated build workspace (fixture catalog).
7. Static production-style build in isolation (1,048 HTML files).
8. Route and sitemap validation (1,045 URLs, no admin URL).
9. Browser smoke tests on the built site (36 pass).
10. Approval gate. The pipeline STOPS here.

If any stage fails, the run ends at that stage. Fix the cause and
run it again. Do not proceed past stage 10 without your two
approvals (push the release branch, then deploy to production with
the migrations in release-sequence order).

## How to approve each stage

For each stage, say the stage name and what it covers, for example
"Approved: Stage 2, migrations 01 and 00". The agent records the
approval and the checks for that stage before running it. No stage
runs on a blanket approval.

## How to deploy (after the pipeline passes and you approve)

Follow the release sequence in order. Do not reorder the stages.

### Stage 1. Pre-release backup

Take a fresh complete pg_dump backup immediately before this
release and verify it. Confirm its encrypted Drive copy and approve
it. Record the backup ID, the verification result, and the Drive
approval. Re-derive the live baseline with the read-only queries in
the release sequence (section 2b) and record the values; those are
the expected values for the rest of the release. Check the catalog
fingerprints (tools.json c1ecc4069158ab81a62aa1387ad921c9, meta.json
35296c9556832d54efe3797ccf2d03a1) and that the three backup schedules
are enabled.

### Stage 2. Migrations 01 is_admin and 00 freeze infrastructure

Run task05b-2026-12-04/01-is-admin-function.sql in the SQL Editor.
It is NOT in the GitHub repo (it contains the admin UID); apply it
from the evidence dir. Then check: it returns true for you, false
for an ordinary user, false for anonymous. Do not go on until the
check for you returns true. Then run
task08-2026-12-04/point2/00-catalog-write-freeze.sql in the SQL
Editor (also from the evidence dir, NOT from the repo). Check: the
site_settings flag catalog_write_freeze reads 'off', the guard
trigger exists, and a normal catalog write still succeeds.

### Stage 3. Migration 03, public form validation

Run the pre-check queries in the migration header first, then run
task05b-2026-12-04/03-public-form-validation.sql. Check: all 8 CHECK
constraints exist; an invalid email, an empty name, or a future
created_at is denied; a normal insert succeeds.

### Stage 4. Migrations 04 and 04b

Run 04-submission-published-columns.sql first, then
04b-submission-published-evidence.sql. Check: the three columns and
the three CHECK constraints exist; a public insert cannot fake a
published marker; an approved submission can be marked published
with evidence.

### Stage 5. Migration 05A, rate-limit infrastructure

Run point3-5/05A-rate-limit-infrastructure.sql. Check: the table and
the function exist, EXECUTE only to service_role, the two public
INSERT policies still exist (policy count still 12), a direct anon
insert still succeeds. This migration restricts nothing, so it can
also be applied early with stages 2 to 4.

### Stage 6. Edge Functions deploy and verify

Deploy newsletter-signup and submit-tool with the server-side
credential held as Edge Function secrets (SUPABASE_URL,
SUPABASE_SERVICE_ROLE_KEY, optional FORM_RATE_LIMIT_SALT), per
supabase/functions/README.md. Verify end to end, in order: valid
signup, duplicate signup (same generic success), invalid email
(400), honeypot (generic success, no row), too-fast submit (generic
success, no row), valid submission, approved-status bypass attempt
(row stored pending, no status or reason), and the rate limits.
This stage MUST come before the Stage 8 website deploy.

### Stage 7. Maintenance window (freeze on)

Close all old dashboard tabs. Take the freeze baseline
(price_changes count and max id, tools last_checked fingerprint,
tools count, sync lock and journal state) and record it.
Test-apply the v3 migration in a transaction, then roll back, and
re-confirm the baseline. Confirm no sync run is in progress. Then
switch the flag on in the SQL Editor:

```sql
update public.site_settings set value = 'on'
  where key = 'catalog_write_freeze';
```

Confirm it reads back 'on', then prove the guard refuses a write
without changing data (update inside a transaction, expect the
freeze error, roll back). Do not start a manual sync during the
window, and keep the window clear of the 04:00 backup and the
05:00 health check.

### Stage 8. Migration 02 v3 and website deployment

Apply 02-price-history-trigger-v3.sql. Check: one trigger, one
function, NO dedupe index, price_changes count unchanged, the
price-change rows intact. Never apply v1 or v2 after v3. Then push
the release branch to GitHub main. Vercel builds from the repo; the
prebuild sync runs in validated mode and must pass. The prebuild
sync only reads from the database, so the freeze does not block it.
After the deploy, check: the dashboard loads (not the "not enabled"
denial); browser checks at 320/390/768/1440 pass with no page
overflow. Expected catalog change: the first validated sync rewrites
tools.json by adopting the website field on all 494 tools, so the
expected tools.json md5 after the sync is
715e261c23f158fe182eda147ba1d901, NOT the pre-release value. That is
not drift. Any other change is drift and must be investigated.
Then switch the freeze OFF:

```sql
update public.site_settings set value = 'off'
  where key = 'catalog_write_freeze';
```

Confirm it reads back 'off' and re-run the freeze verification
(counts and fingerprints match the Stage 7 baseline, so no catalog
write happened during the window). Only then go to Stage 9.

### Stage 9. Verify the dashboard and the switched public forms

The freeze is OFF by now. Check: the dashboard loads with the
correct counts; one test edit logs exactly one history row dated
today, then undo it and confirm the undo also logs exactly one row;
the duplicate check confirms zero rows; both forms work through
the endpoints (valid signup, duplicate signup with the identical
generic success, valid submission stored pending). There is no
localStorage fallback: a failed request shows an error and keeps the
input.

### Stage 10. Migration 05B, restrict public inserts (LAST)

Only after 05A is applied, the functions are deployed and verified,
and the forms are switched and verified. Run
point3-5/05B-restrict-public-inserts.sql. Check: the two public
INSERT policies are gone (policy count now 10, not 12); anon INSERT
is revoked on both tables; a direct anon insert is denied; the
functions still insert; the dashboard can still read and delete
subscribers and approve submissions.

### Stage 11. Final production acceptance

Re-check the catalog fingerprints (tools.json now the post-sync
value above, meta.json unchanged), the live counts against the
Stage 1 baseline, the 12 original price-change rows byte-identical,
backup_reader still SELECT only, policies 10, the three backup
schedules still enabled, the freeze flag reads 'off', the dashboard
verified live, and the forms verified through the endpoints. Record
the release in the evidence dir before any further release attempt.

## How to verify after the release

- The live site serves the new catalog: the homepage and a sample
  of tool review pages load, live tool count 494.
- The admin login works with the is_admin RPC; an ordinary user
  still sees "Access denied".
- The dashboard shows the correct counts.
- One test edit creates exactly one price-history row; the undo
  creates exactly one more.
- The newsletter and submission forms return the Edge Function
  responses (duplicate signup gives the identical generic success).
- The backup schedules are still enabled (04:00, 05:00, Sunday
  09:00, Asia/Dhaka).
- backup_reader grants are unchanged (SELECT only).
- The freeze flag reads 'off' and no catalog write happened during
  the window (Stage 7 verification).
- The live sitemap lists the new review URLs and no admin URL.

## How to roll back

Roll back in reverse order: 05B, 05A, 04b, 04, 03, 02 v3, 01, 00,
using the rollback files in supabase/migrations-rollback/ (the 00
freeze rollback is in the Task 08.0 Point 2 evidence dir). If the
Stage 8 v3 migration or the website deploy is rolled back, lift the
freeze FIRST, then roll back. Never roll back a single half of a
paired change:

- 05B before 05A. Rolling back 05A while 05B is still in place
  breaks both forms.
- The trigger and the dashboard code are a pair. Roll back
  supabase/migrations-rollback/02-price-history-trigger-v3-rollback.sql
  AND re-deploy the old dashboard code together. One without the
  other either logs no history or logs every save twice.
- 04b before 04.
- 01 only after the old dashboard code is restored, or you lock
  yourself out.
- A write attempted during the freeze needs no replay: it failed
  cleanly, nothing was queued, and nothing was half-written. The
  admin re-enters any such edit by hand after the rollback.

After any rollback, re-run the Stage 11 close-out checks and record
the rollback and the reason in the evidence dir before any further
release attempt.

## What the pipeline does NOT do

It does not push, deploy, or apply anything to production. It does
not touch the backup schedules. It does not change any production
role, policy, or grant. It does not create a Vercel preview
deployment. Staging is a local static export served locally, with
fixture data and an isolated database.

## If something looks wrong

Stop at the failed check and go to Rollback. Do not skip a check and
do not run the next stage to "see if it fixes itself". Record what
failed, in which stage, with the exact check output, in the evidence
dir before trying again.
