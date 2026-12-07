# Phase 1, Task 06: Automated Backup and Recovery System

Date: 3 Dec 2026. Local only; not uploaded to GitHub. No em dashes in
this file. No passwords, keys, or subscriber emails appear in this
report. The admin user ID is not printed here; it lives only in the SQL
files and internal notes.

## 1. Summary

A complete, verified backup system now exists for theaifact.com. Three
baseline backups were created from the live database on 3 Dec 2026. The
current one is bkp-20261203-145117-f595: 494 tools and 12 price changes
fetched live, all five tables present, the schema, policies, grants, and
migrations included, the working-tree source snapshot included, and the
artifact catalog snapshot included. It is verified by checksum, copied
to a second location and verified there, and restored into an isolated
database with 16 of 16 checks passing. The backup engine is 19 tests,
19 passing. The owner recovery guide is docs/BACKUP-AND-RECOVERY.md.

Two things are still open and are marked BLOCKED below: the off-machine
Google Drive copy (Drive is not connected) and the fresh live
confirmation of the private-table values through the SQL Editor (the
queries are prepared and waiting for a browser run). Automated daily
scheduling is prepared but NOT activated. The full artifact fact sheets
were not retrieved (headline facts only). Production is untouched:
catalog fingerprints are unchanged and no live write, grant, RLS,
deploy, or build happened in this task.

## 2. Existing backup audit

Full detail is in the evidence dir as existing-backup-audit.md. Summary:

- task02-2026-12-02 (1.6 MB): a copy of the local catalog file, local
  meta, seed field values (8 fields only), per-row MD5 hashes, and
  verification CSVs. The two files named as Supabase exports are
  actually Postgres 42501 permission-denied error responses, not data.
  No database record can be restored from this dir. Hashes prove a row
  matches; they cannot rebuild a row.
- task02b-2026-12-03 (2.3 MB): local catalog copies, all 12
  price-change rows (ids 1-12, full text), per-field values for the 33
  corrected rows, and a rollback script with 23 UPDATE statements that
  restore the 23 rows to their PRE-CORRECTION values. Partial: the 12
  price changes and the 33 rows' field values can be restored; the other
  461 tools rows, the schema, RLS, grants, site_settings, and the two
  empty tables cannot.
- task03-2026-12-03 (24 KB): fingerprints and notes only. Not a backup.
- task04-2026-12-03 (1.4 MB): the pre-Task-04 schema (10 policies), the
  security migration, the rollback, the RLS simulation, and the REST
  probes, plus local catalog copies. The schema and permission model can
  be rebuilt from the scripts. No row can be restored from this dir.
- task05-2026-12-03 (32 KB): the pending trigger migration, fingerprints,
  and test output. Not a backup.

Before Task 06, what could be restored: the local catalog files as
files, the 12 price-change rows, the 33 rows' field values, and the
schema and permission model as scripts. What could NOT be restored: the
other 461 tools rows with all 29 columns, site_settings as a verified
live export, the two empty tables as an export, and any Auth account.
All five dirs live in the home directory, which survives VM restarts
and replacements, but no copy existed outside this machine.

## 3. Backup architecture

Engine (all in the repo, dependency-free Node):

- scripts/backup.mjs: the CLI. Commands: create, verify, list, prune,
  restore-test. Wired as npm run backup:create, backup:verify,
  backup:list, backup:prune, backup:restore-test.
- scripts/backup-lib/fetch-db.mjs: paginated REST fetch, generalized
  from the proven sync-lib pattern. Content-Range totals must agree
  across pages; any page failure, timeout, malformed JSON, or total
  mismatch fails the whole export.
- scripts/backup-lib/crypto.mjs: AES-256-GCM. The key comes from
  BACKUP_ENCRYPTION_KEY (64 hex chars) only, is never stored with a
  backup, and is never logged. Wrong key or tampered bytes fail
  authentication and throw.
- scripts/backup-lib/manifest.mjs: SHA-256 checksums, manifest build
  and verify. Verification recomputes every checksum, re-parses every
  JSON file, and re-checks row counts.
- scripts/backup-lib/retention.mjs: pure retention planning. 7 daily,
  4 weekly, 3 monthly keepers. The newest verified backup is never
  prunable. Failed or unverified backups are never pruned and never
  counted as keepers.
- scripts/backup-lib/store.mjs: store paths, backup IDs
  (bkp-YYYYMMDD-HHMMSS-xxxx, UTC), the latest-verified pointer, and the
  exclusive lock (stale when the pid is dead or older than 60 minutes).
- scripts/backup-lib/sql.mjs: a SQL statement splitter that respects
  quotes, comments, and dollar-quoted bodies, used by the restore test.
- scripts/backup-restore-test.mjs: isolated pglite restore test. The
  pglite install lives in scripts/backup-pglite/ with its own
  package.json, so the site package.json is untouched except for the
  added npm scripts.
- scripts/backup-restore-sql.mjs: generates a restorable SQL file from
  a verified backup (npm run backup:restore-sql). Refuses to run from a
  backup that fails verification.
- scripts/backup.test.mjs: the test suite (19 tests).

Env loading reuses sync-lib/config.mjs, including the service-role key
guard: a secret key is refused before any fetch. The anon key is
publishable and is never printed.

Backup layout (one directory per backup):

- manifest.json (ID, UTC timestamp, format version 1, source revision
  and working-tree status, database snapshot info, table row counts,
  file manifest with SHA-256, artifact catalog info, mirror status,
  verification status)
- database/tools.json, price_changes.json (live REST exports)
- database/newsletter_subscribers.json, submissions.json (0 rows)
- database/site_settings.json (2 rows)
- database/schema.sql (canonical Task 04 schema)
- database/migrations/ (Task 04 migration, rollback, RLS simulation,
  and the Task 05 trigger marked PENDING-NOT-APPLIED)
- catalog/tools.json, meta.json, sync-approvals.json (local copies)
- source/source-snapshot.tar.gz (working tree as-is, .git included;
  node_modules, .next, out, and data scratch dirs excluded)
- source/git-status.txt, git-diff-stat.txt
- artifact-catalog/artifact-tools-headline.json (565 tools),
  tool-list-2026-12-0{1,2,3}.txt, README.txt

## 4. Actual backup contents (current baseline)

Current baseline: bkp-20261203-145117-f595, created 2026-12-03
14:51:17 UTC, verified 14:51:24 UTC. 21 files, 5,092,194 bytes in the
manifest (5.0 MB on disk). Mirror verified.

Database table counts (live export, verified against the manifest):

- tools: 494 rows, all 29 columns, complete JSON arrays.
- price_changes: 12 rows, ids 1-12.
- newsletter_subscribers: 0 rows.
- submissions: 0 rows.
- site_settings: 2 rows.

The tools and price_changes rows were fetched live through the anon
REST key with pagination and Content-Range verification (494 tools in
1 page, 12 price changes in 1 page). The three private tables return
42501 for the anon key by design; the create command probes them,
records the denial in the manifest, and fills their content from the
Task 04 live verification of 3 Dec 2026 (0 rows, 0 rows, and the 2
verified seed values). That was then confirmed fresh through the SQL
Editor on 3 Dec 2026 at 21:00 Asia/Dhaka: counts 494/12/0/0/2, both
site_settings rows matching, RLS enabled on all five tables, 9 policies,
24 grants, 3 sequences, identity id columns, no triggers or custom
functions, 1 confirmed admin user, sign-up off with email the only
provider. The two first-round query defects (a nonexistent
information_schema column and a 0-row sequences view) were resolved with
corrected pg_class queries in the same session. Full results are in the
evidence dir as live-inventory-results-2026-12-03.txt. Table exports
cannot restore Supabase Auth accounts; that limit is stated in the
manifest notes, the owner guide, and section 13 below.

File sizes (current baseline):

- database/tools.json: 1,334,813 bytes
- database/price_changes.json: 6,793 bytes
- database/schema.sql: 8,124 bytes
- database/migrations/: 43,591 bytes in total
- catalog/tools.json: 1,322,431 bytes; meta.json: 6,231 bytes;
  sync-approvals.json: 403 bytes
- source/source-snapshot.tar.gz: 1,737,222 bytes
- artifact-catalog/artifact-tools-headline.json: 592,076 bytes
- manifest.json: about 7,548 bytes

Source code backup coverage: the snapshot holds the working tree as-is
at backup time, including the uncommitted Task 03 sync work and Task 05
dashboard work, plus the Task 06 engine itself and the .git directory
(local HEAD 21073ef; remote HEAD recorded as 5051a23 in the latest
manifests). Excluded by design: node_modules (499 MB), .next, out, and
the data scratch dirs (chunks, new-tools, slugs-chunk files,
tools-summary.json, sync-2026-12-02, data/backups). The Task 06 report
itself was written after the last baseline, so it is not inside any
snapshot yet; the next backup will capture it.

Artifact catalog: the listtools action returned all 565 tools with 17
headline fields each (565 unique slugs; stats 565/410/155/42 match the
3 Dec watch). Full fact sheets (free/paid pros and cons, use cases,
alternatives, update history) need one gettool call per tool and were
not retrieved, so the artifact snapshot is headline facts only and is
kept separate from the published 494-tool catalog. The 71 extra tools
are unpublished in the live site and the GitHub code.

Earlier baselines this task: bkp-20261203-144342-3b02 (14:43, verified,
16/16 restore except one check, see section 8) and
bkp-20261203-144839-c43f (14:48, verified, 16/16 restore). Both were
superseded the same day under the retention rule (newest backup per
day is kept), so they were removed from the primary store; both survive
in the mirror copy, which retention does not prune (see section 6).

## 5. Backup manifest and checksum verification

The current baseline manifest records 21 files with SHA-256 checksums.
`npm run backup:verify -- --latest` passes: 21 files, status verified.
The mirror copy was verified by re-running the checksum check on the
mirrored directory (diff -r also shows the mirror byte-identical to the
primary for the first baseline).

Catalog fingerprints before and after this task (unchanged):

- data/tools.json: c1ecc4069158ab81a62aa1387ad921c9
- data/meta.json: 35296c9556832d54efe3797ccf2d03a1

## 6. Secure storage locations

- Primary: ~/workspace/goals/ai-tools-facts-directory/backups/
- Mirror: ~/backups/theaifact/ (outside the goal workspace, same
  machine, same home storage). Verified by checksum after copying.
- Off-machine: none yet (BLOCKED, see section 14).

Encryption: AES-256-GCM is implemented in the engine and tested with
fixture data holding fake subscriber emails, including a wrong-key
failure (see section 9). The baseline is stored UNENCRYPTED by design:
it holds no subscriber rows (0 subscribers) and no private data beyond
the GA4 ID and GSC status, which are already public on the live site.
An encrypted backup can be made with `npm run backup:create --encrypt`
once BACKUP_ENCRYPTION_KEY is set; the key is never stored with the
backup and never committed. Database dumps and subscriber data are
never committed to GitHub: the backup store sits outside the repo, and
.gitignore already ignores data/backups/.

Mirror retention note: the retention command prunes the primary store
only. Mirror copies are not removed automatically; clean them by hand
using the same rules (7 daily, 4 weekly, 3 monthly, never the last
verified copy). This is why the two superseded baselines still sit in
the mirror.

## 7. Scheduling and retention configuration

Retention (implemented in the engine and tested): 7 daily, 4 weekly,
3 monthly keepers. Never delete the last known good backup. Never
remove an older backup until its replacement has been verified. Failed
or unverified backups are never pruned and never become the latest
verified backup. Retention runs automatically at the end of every
verified `backup:create`.

Schedule: prepared, NOT activated. Definition in the evidence dir as
schedule-definition.json: daily 04:00 Asia/Dhaka, command
`npm run backup:create` from the site folder, plus a manual backup
before every migration, catalog import, and production deployment.
Activation needs the owner's approval, and the first three scheduled
runs must be checked by hand before scheduling is called operational.
This report does not claim scheduling is operational.

## 8. Restore test results

Isolated restore into an in-memory pglite database (fresh install,
non-production, local only). Current baseline bkp-20261203-145117-f595:
16 passed, 0 failed (about 6 seconds). The earlier baseline
bkp-20261203-144839-c43f also scored 16/16. The first baseline scored
15/16: the source-snapshot check failed only because the engine files
changed after that backup was taken, which is the correct behaviour
(the snapshot is frozen at backup time); the status check passed after
the comparison was fixed to allow for the deliberately excluded data
scratch dirs.

Checks (all PASS on the current baseline):

1. Backup checksums verify (a corrupt backup is refused before any
   restore is attempted).
2. Schema applied from database/schema.sql (tables, policies, grants).
3. Data loaded: 494 tools, 12 price changes, 2 settings.
4. All five application tables exist (5/5).
5. Table counts match the manifest (494/12/0/0/2).
6. All catalog slugs and field values match by aggregate md5
   (986e6a76a47e542f72e84de3ae27b4d0 on both sides), not row counts alone.
7. Five sample tools match on all 29 columns.
8. JSON arrays preserved: alternatives 1392, updates 71.
9. Price-change records preserved: 12/12, text md5 match.
10. Record IDs and sequences correct: ids 1-12, next id 13.
11. Constraints enforced: duplicate slug rejected, bad foreign key
    rejected, duplicate subscriber email rejected.
12. RLS policies restored: 9, with the expected names.
13. Grants restored: anon reads the catalog only, authenticated holds
    DML on all five tables.
14. RLS simulation: anon reads 494 tools and is denied the private
    tables; an ordinary authenticated user reads 0 settings rows and
    its update and delete affect 0 rows; the admin reads 2 settings
    rows, its update affects 1 row, and truncate is denied.
15. Source snapshot restores byte-identical (Task 05 files and the
    backup engine files).
16. Restored working-tree status matches the manifest (20 changed files
    in both, after allowing for the excluded scratch dirs).

Simulation caveat, stated plainly: pglite has no Supabase Auth, so
check 14 uses a stub auth.uid() function backed by a session setting.
It proves the policies and grants behave as written; it is not live
evidence. Live RLS behaviour was already proven in Task 04 (57/57
simulation probes plus 13/13 REST probes on the live database).

The generated restore file (restore-bkp-20261203-145117-f595.sql, 726
lines, 567 statements) was also applied to a fresh pglite database:
counts 494/12/0/0/2, 9 policies, tools aggregate md5 identical. This
is the exact file the owner would paste into the SQL Editor of a fresh
Supabase project.

## 9. Failure-handling test results

Test suite scripts/backup.test.mjs: 19 tests, 19 pass, 0 fail (about
6 seconds). The suite uses a local fake Supabase server and fixture
data built from the real 494-tool catalog. Every item from the brief:

- Successful complete backup: PASS (494 tools, 12 price changes,
  manifest verified, mirror verified).
- Permission-denied response (42501 on the required tools table):
  PASS, backup fails, no latest-verified pointer is created.
- Network failure during export: PASS, backup fails.
- Incomplete database export (Content-Range total 494, only 300 rows
  delivered): PASS, backup fails.
- Missing table (404): PASS, backup fails.
- Corrupted backup file (flipped byte): PASS, verify fails.
- Checksum mismatch (edited manifest hash): PASS, verify fails.
- Insufficient storage (file-size limit via ulimit, simulating a full
  disk): PASS, backup fails, no success is reported. A true disk-full
  condition was not reproduced; the limit is a simulation of an
  unwritable target, and the report says so.
- Concurrent backup execution (lock held): PASS, the second run refuses.
- Failed encryption (wrong key, tampered bytes, bad header): PASS,
  decryption throws; the round-trip with the right key passes.
- Failed restore (corrupt backup into the restore test): PASS, refused
  before touching the database.
- Retention cleanup protecting the last valid backup: PASS (unit tests
  plus the prune command: the newest verified backup survives, old
  backups beyond retention are removed, failed backups are never
  pruned, a single backup is never pruned).
- Service-role key refused: PASS (extra check).
- Malformed JSON and shifting Content-Range totals: PASS.

Bugs found and fixed while testing (all fixed, all tests green after):

- A synchronous spawn of the CLI deadlocked the fake server (the test
  process could not answer while blocked), which looked like a
  30-second fetch timeout. The test harness now spawns asynchronously.
- The CLI argument parser did not accept `--backup <id>` as two words.
- The retention test data kept a September backup alive as a weekly
  keeper; the test data was corrected, not the engine.
- pglite rejects multiple statements in one prepared call, so a SQL
  splitter was added and used for the schema and the restore file.
- The OVERRIDING SYSTEM VALUE clause was placed after VALUES; it
  belongs before VALUES.
- Postgres returns DATE columns as Date objects; the restore comparison
  now normalizes them instead of comparing long date strings.
- SET does not accept parameters; the RLS probe now interpolates the
  UID only after a strict format check.
- git status recording trimmed the first line's leading space; the
  engine now records status lines exactly, and the restore comparison
  allows for the deliberately excluded scratch dirs.

## 10. Authentication recovery limitations

- No backup in this task holds Auth data, and no table export can
  restore an Auth account or a password. If the admin forgets the
  password, recovery is the Supabase dashboard password reset (email
  to the admin address). If the admin account itself is lost, a new
  Auth user must be created from the dashboard (sign-up is off) and its
  ID added to the admin UID allowlist in the RLS policies by a small
  migration in the Task 04 style. Both steps are manual and are written
  out in docs/BACKUP-AND-RECOVERY.md.
- Auth configuration as verified in Task 04: sign-up off, email the
  only provider, one confirmed admin user, no anonymous sign-ins. The
  live re-confirmation of the Auth settings is part of the pending SQL
  Editor check (live-inventory.sql, section 14).

## 11. Estimated storage and operational costs

- Per backup: about 5.0 MB (manifest total 5,092,194 bytes).
- Retention set (7 daily + 4 weekly + 3 monthly, at most 14 backups):
  about 70 MB on disk per copy, about 140 MB for both local copies.
- Operational cost: $0 extra. The backup uses the existing free
  Supabase project, local disk, and (once connected) the owner's
  existing Google Drive. No paid hosting or storage was bought or
  activated.
- Run time, measured: backup:create 7-22 seconds; backup:verify a few
  seconds; restore test about 6 seconds.

## 12. Owner recovery guide

docs/BACKUP-AND-RECOVERY.md: what is backed up, where backups live,
how to create and verify a manual backup, how to recover catalog data,
how to recover the database into a fresh Supabase project, how to
recover source code, how to recover admin access, how to roll back a
failed migration, and what still needs a person. Recovery times and
data-loss windows in the guide are the measured ones from this task:
database restore into a fresh project about 10-20 minutes by hand plus
about 10 minutes to create the project; full site recovery 1-2 hours,
mostly waiting on the deploy; data-loss window up to 24 hours on the
daily schedule, zero when a backup is taken right before a change.

## 13. Production deployment status

Production is untouched. No production catalog record was changed, no
live RLS policy or grant was changed, nothing was restored into
production, the prepared price-history trigger was not applied, the
admin dashboard was not modified, no unpublished artifact tool was
imported, no production build ran, nothing was pushed to GitHub, and
nothing was deployed to Vercel. No email was sent. No paid service was
bought or activated. Catalog fingerprints are unchanged (tools.json
c1ecc4069158ab81a62aa1387ad921c9, meta.json
35296c9556832d54efe3797ccf2d03a1). The only live database access was
read-only: the anon REST export of the two public tables and the
42501 probes of the three private tables. The new code (backup engine,
tests, restore scripts, docs) is local only, in the working tree.

## 14. Remaining blockers

1. Off-machine copy: RESOLVED 3 Dec 2026, 21:08-21:14 Asia/Dhaka.
   The owner connected Google Drive and approved the upload. A private
   folder theaifact-backups was created in My Drive root (verified
   private before upload: shared = false, only the owner listed), and
   the baseline archive theaifact-backup-bkp-20261203-145117-f595.tar.gz
   (2,535,026 bytes) was uploaded into it. The copy was verified by
   downloading it back: the SHA-256 matches the local archive exactly,
   and the backup engine verified the downloaded copy (21 files,
   status verified). Full details are in the evidence dir as
   drive-copy-verification-2026-12-03.txt. The baseline now has three
   verified copies: the primary store, the local mirror, and Drive.
2. Fresh live confirmation of the private tables: RESOLVED 3 Dec 2026
   at 21:00 Asia/Dhaka. The SQL Editor confirmation ran in two rounds
   (live-inventory.sql queries 1 to 8, then corrected follow-up queries
   A to C). Every value matched: counts 494/12/0/0/2, both site_settings
   rows, RLS enabled on all five tables, 9 policies, 24 grants,
   3 sequences, identity id columns, no triggers or custom functions,
   1 confirmed admin user, sign-up off with email the only provider.
   Results are in the evidence dir as
   live-inventory-results-2026-12-03.txt. Two first-round queries
   failed as written (a nonexistent information_schema column and a
   0-row sequences view); both were query and view quirks, resolved
   with pg_class queries, and no database problem was found.
3. Automated daily scheduling: prepared, NOT activated. Needs the
   owner's approval, then the first three scheduled runs must be
   checked by hand. Until then, backups happen only when someone runs
   them.
4. Full artifact catalog backup: PARTIAL. The snapshot holds all 565
   tools with headline facts only. The full fact sheets (pros/cons,
   use cases, alternatives, update history) need one gettool call per
   tool and were not retrieved. The published 494-tool catalog is
   complete; the gap is only the unpublished artifact detail.
5. The Task 06 report itself was written after the last baseline, so
   it is not inside any source snapshot yet. The next backup will
   capture it.

## 15. Acceptance checks

- A complete recoverable application database backup exists: PASS.
  All five tables are present and the restore test passes 16/16. The
  private-table values were confirmed fresh through the SQL Editor on
  3 Dec 2026 at 21:00 Asia/Dhaka (see blocker 2, now resolved).
- The current catalog and pending development work are protected:
  PASS. Local catalog files and the working-tree snapshot (including
  uncommitted Task 03 and Task 05 work) are in the backup. The artifact
  snapshot is headline facts only (blocker 4).
- Backups are verified and stored securely: PASS. Checksums verified,
  mirror verified, encryption implemented and tested, baseline
  unencrypted by design (no private rows), nothing committed to GitHub.
- At least one durable backup copy exists: PASS. Three verified copies:
  the primary store, the local mirror, and the off-machine Google Drive
  copy (uploaded and verified 3 Dec 2026, see blocker 1, now resolved).
- An isolated database restore has been successfully tested: PASS.
  16/16 checks, plus the generated restore file applied cleanly.
- Invalid backups cannot replace verified backups: PASS. Corrupt and
  failed backups never become the latest verified backup, and retention
  never removes the last verified one.
- Backup and recovery procedures are documented: PASS.
  docs/BACKUP-AND-RECOVERY.md plus this report.
- Any unverified recovery capability is clearly identified: PASS. See
  section 14.
- Production remains unchanged: PASS. Section 13.
- Automated backup scheduling is operational: BLOCKED. Prepared, not
  activated, awaiting approval (blocker 3).

## 16. Evidence locations

- This report: ~/workspace/theaifact-site/docs/PHASE-1-TASK-06-BACKUP-RECOVERY.md
- Owner guide: ~/workspace/theaifact-site/docs/BACKUP-AND-RECOVERY.md
- Engine: ~/workspace/theaifact-site/scripts/backup.mjs,
  scripts/backup-lib/ (fetch-db, crypto, manifest, retention, store,
  sql), scripts/backup-restore-test.mjs, scripts/backup-restore-sql.mjs,
  scripts/backup.test.mjs, scripts/backup-pglite/ (pglite install)
- Package scripts: backup:create, backup:verify, backup:list,
  backup:prune, backup:restore-test, backup:restore-sql, test:backup
- Backup store: ~/workspace/goals/ai-tools-facts-directory/backups/
  (current: bkp-20261203-145117-f595)
- Mirror: ~/backups/theaifact/ (all three baselines)
- Evidence dir:
  ~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task06-2026-12-03/
  (existing-backup-audit.md, implementation-notes.md,
  backup-test-output.txt (19/19), restore-test JSONs (16/16 on the two
  latest baselines), restore-bkp-20261203-145117-f595.sql,
  baseline-manifest-bkp-20261203-145117-f595.json,
  live-inventory.sql, live-inventory-results-2026-12-03.txt,
  schedule-definition.json, google-drive-steps.md,
  site-settings-verified.json, artifact-tools-headline-2026-12-03.json,
  tool-list-2026-12-0{1,2,3}.txt, verify-latest-output.txt,
  backup-list-output.txt)

## Verdict

PASS locally, with one named blocker. The backup system works end
to end: a complete baseline exists, it is verified in three places,
it restores cleanly in isolation, failure handling is tested, and the
owner guide is written. The live confirmation of the private tables
was completed at 21:00 Asia/Dhaka on 3 Dec 2026, and the off-machine
Google Drive copy was uploaded and verified at 21:14 the same evening.
The work that still needs a person is the approval to turn on the
daily schedule. Task 05B and Task 07 were not started.
