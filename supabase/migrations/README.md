# Supabase migrations for theaifact.com (Phase 1, Task 07 release; revised Task 08.0 Point 2)

Status: most files in this directory have been applied to
production, each with the owner's separate approval, in the order
given in the release sequence (see the Task 05B corrections
release-sequence.md in the evidence dir). Applied: 00, 00b, 03, 04,
04b, 05A, 05C, 04c, 04d, 00c (04c and 04d applied 5 Dec 2026, after
Stage 6, before Stage 7; see the publication constraint correction
report; 00c applied 6 Dec 2026, after Stage 6, before Stage 7; see
the freeze-gap correction report). Still PREPARED ONLY: 02 (Stage 8) and 05B (Stage 10, LAST).
Nothing still unapplied here may be run without the owner's separate
approval, in the order given in the release sequence.
The release sequence is 11 stages: Stage 1 backup, Stage 2
migrations 01 and 00, Stage 3 migration 03, Stage 4 migrations 04
and 04b, Stage 5 migration 05A, Stage 6 Edge Functions deploy,
Stage 7 maintenance window (freeze on), Stage 8 migration 02 v3
and website deploy, Stage 9 dashboard and forms verification,
Stage 10 migration 05B (LAST), Stage 11 final acceptance.

## This directory holds forward migrations ONLY

Every file in this directory is a forward migration. No rollback
file sits here. Rollbacks live in supabase/migrations-rollback/,
one per migration, with the same name plus -rollback.sql, so no
automated migration runner can apply a rollback by accident. If a
file here ends in -rollback.sql, that is an error: move it to
supabase/migrations-rollback/ and stop before running anything.

## Files in this directory

- 00-catalog-write-freeze.sql: the freeze infrastructure (flag
  plus guard trigger). Apply in Stage 2, with migration 01.
  Rollback: supabase/migrations-rollback/00-catalog-write-freeze-rollback.sql.
- 02-price-history-trigger-v3.sql: price-history trigger, no dedupe
  index; every genuine change inserts one row. It supersedes v2
  and v1; never apply v1 or v2 after v3. Apply in Stage 8, inside
  the Stage 7 maintenance window, together with the website deploy.
  Rollback: supabase/migrations-rollback/02-price-history-trigger-v3-rollback.sql.
- 03-public-form-validation.sql: 8 CHECK constraints on
  newsletter_subscribers and submissions. Run the pre-check queries in
  the migration header before applying to production. Apply in
  Stage 3. Rollback:
  supabase/migrations-rollback/03-public-form-validation-rollback.sql.
- 04-submission-published-columns.sql: adds published_slug
  and published_at to submissions, plus 2 CHECK constraints.
  Apply in Stage 4, before 04b. Rollback:
  supabase/migrations-rollback/04-submission-published-columns-rollback.sql.
- 04b-submission-published-evidence.sql: adds
  published_evidence plus 1 CHECK constraint. Apply AFTER 04,
  in Stage 4. Rollback:
  supabase/migrations-rollback/04b-submission-published-evidence-rollback.sql.
- 04c-publication-constraint-correction.sql: revises the Stage 4
  publication constraints: the pair constraint now requires
  published_slug, published_at AND published_evidence together
  or all NULL, and the not-pending constraint is replaced by an
  approved-only constraint (a published marker may be set only
  when status = 'approved'). APPLIED to production 5 Dec 2026
  23:41 +06, approved by the owner 5 Dec 2026 23:34 +06.
  Rollback:
  supabase/migrations-rollback/04c-publication-constraint-correction-rollback.sql.
- 04d-publication-constraint-values-nonempty.sql: adds the
  submissions_published_values_nonempty CHECK constraint: a
  published slug or evidence, when present, must contain a
  non-whitespace character (regex \S, single backslash; covers
  spaces, tabs, newlines and other whitespace). APPLIED to
  production 5 Dec 2026 23:42 +06, approved by the owner
  5 Dec 2026 23:34 +06. Rollback:
  supabase/migrations-rollback/04d-publication-constraint-values-nonempty-rollback.sql.
- 00c-catalog-write-freeze-price-changes.sql: adds one freeze
  trigger, catalog_write_freeze_trigger_price_changes, BEFORE
  INSERT OR UPDATE OR DELETE on public.price_changes, calling
  the same catalog_write_freeze_guard function as the tools
  trigger. It closes the freeze gap: before 00c, a direct
  price_changes write succeeded while the freeze was ON (verified
  in isolation 6 Dec 2026). No change to the tools trigger, the
  guard function, any RLS policy, or any grant. APPLIED to
  production 6 Dec 2026 09:34-09:36 +06, approved by the owner
  6 Dec 2026 09:33 +06. Rollback:
  supabase/migrations-rollback/00c-catalog-write-freeze-price-changes-rollback.sql.
  LIMITATION (stated in the migration header): a REPEATABLE READ
  (or SERIALIZABLE) transaction whose first statement ran before
  the freeze can still write, because the guard reads the flag
  from the transaction's old snapshot; the mitigation is the
  pre-lift content fingerprint check plus the window procedure
  confirming no long-lived transaction is open.
- 05A-rate-limit-infrastructure.sql: creates
  public.form_rate_limits and SECURITY DEFINER
  check_form_rate_limit; service-role-only permissions, plus a
  read-only SELECT grant on the table (and USAGE, SELECT on its
  sequence) to backup_reader, so the daily pg_dump can lock and
  dump the table (Task 08B, Point 4); restricts nothing. Apply in
  Stage 5 (may be applied early, with Stages 2 to 4). Rollback:
  supabase/migrations-rollback/05A-rate-limit-infrastructure-rollback.sql.
- 05B-restrict-public-inserts.sql: drops the two public INSERT
  policies; revokes INSERT from anon on both tables. Apply LAST,
  in Stage 10, only after the Edge Functions are deployed and
  verified and the forms are switched and verified. Rollback:
  supabase/migrations-rollback/05B-restrict-public-inserts-rollback.sql.

## Not in this directory (applied from the evidence dir)

- 01-is-admin-function.sql: the is_admin migration. It is NOT in
  this directory, on purpose: it embeds the admin UID allowlist
  and must never enter this public repository. Apply it directly
  from the evidence dir
  (task05b-2026-12-04/01-is-admin-function.sql) in the SQL Editor,
  as Stage 2 of the release sequence. Migration 01 must be applied
  and verified FIRST, before the dashboard code in this release is
  deployed, or the admin will be locked out. Its rollback is in
  supabase/migrations-rollback/01-is-admin-function-rollback.sql.

## Application order (from the release sequence)

1. Stage 1: fresh verified pre-release backup, baseline re-derived.
2. Stage 2: migration 01 (from the evidence dir, SQL Editor),
   verify the RPC; freeze infrastructure 00 (in this directory),
   verify the flag is 'off' and the guard exists.
3. Stage 3: migration 03 (pre-checks first).
4. Stage 4: migrations 04, then 04b.
4c. After Stage 6, before Stage 7: migrations 04c (publication
    constraint correction), then 04d (values-nonempty constraint),
    each with separate owner approval. Applied 5 Dec 2026.
4d. After Stage 6, before Stage 7: migration 00c (freeze-gap
    correction), with separate owner approval. Applied 6 Dec 2026
    09:34-09:36 +06, approved by the owner 6 Dec 2026 09:33 +06.
5. Stage 5: migration 05A.
6. Stage 6: Edge Functions deploy and verify (separate track).
   This MUST come before the Stage 8 website deploy, because the
   deployed site carries the switched forms.
7. Stage 7: maintenance window: close old dashboard tabs, take
   the freeze baseline, test-apply v3 in a transaction and roll
   back, switch the freeze flag on, prove the guard refuses a
   write.
8. Stage 8: migration 02 v3, then deploy the site code (push to
   GitHub main; Vercel builds from the repo; the prebuild sync
   runs in validated mode and must pass). Switch the freeze flag
   off at the end of the stage, after the new code is verified
   live, and re-run the freeze verification.
9. Stage 9: verify the dashboard and the switched public forms.
10. Stage 10: migration 05B (LAST, only after the functions are
    verified and the forms are switched and verified).
11. Stage 11: final production acceptance.

## Safety notes

- No file in this directory contains a credential value, a password, an
  API key, or the admin UID. The admin UID lives only in the 01
  migration file in the evidence dir, never in this repo.
- No migration here changes an RLS policy or a grant, except 01, which
  grants EXECUTE on the new is_admin function to anon and authenticated
  only, and 05A, which grants read-only SELECT on the new
  form_rate_limits table (and USAGE, SELECT on its sequence) to
  backup_reader so the daily pg_dump can back it up.
- After each migration, verify: counts unchanged (tools 494,
  price_changes 12, newsletter_subscribers 0, submissions 0,
  site_settings 2, except 3 while the freeze flag row exists), policies still 12 (10 only after migration 05B),
  backup_reader still SELECT only on the catalog tables and the
  three sequences (plus SELECT on form_rate_limits after 05A), and the three backup schedules still
  enabled and unchanged.
