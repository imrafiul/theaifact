# Phase 1, Task 06B: Backup Security and Reliability Hardening

Date: 3 December 2026. Status: COMPLETE. Engine hardening done and
tested; the new encrypted baseline is built, verified, and
restore-tested from fresh live data; the encrypted Drive copy is
uploaded and verified by download, checksum, decrypt, and restore-test.
Nothing in this task was pushed to GitHub, deployed to Vercel, or
changed in production.

## Scope

The parent searched memory, the workspace, and the chats for a
separately supplied Task 06B brief and found none. This task therefore
works from the 8 requirements in the user's message, listed as points 1
to 8 below. No additional requirements were invented, and Task 05 was
not redone. Task 05B and Task 07 were not started.

After the work began, the owner supplied an authoritative acceptance
checklist. Where it differs from the 8 points, the checklist governs.
The checklist extends the 8 points with: fresh live verification of
even the 0-row tables; preservation of complete records, JSON fields,
IDs, timestamps, schema, policies, grants, and actual sequence states;
a Git-history credential audit; protection of temporary plaintext files;
an independently recoverable encryption key; decrypt-and-restore
verification of the Drive copy; preserving the last verified independent
backup; PID-based lock recovery; advancing the latest-verified pointer
only after validation; distinguishing local verification from
independent-storage verification; the seven recovery-guide corrections;
pre-migration and pre-deployment backups; and the full test list in
point 8. Each requirement below is marked PASS, FAIL, or BLOCKED with
actual evidence and remaining limitations.

Completion stage. The fresh live read of the private tables arrived
from the parent's browser (Supabase SQL Editor, 3 December 2026
22:12-22:16 Asia/Dhaka) and points 1 and 4 were then finished: a new
encrypted baseline was built from that read plus fresh live REST
exports, verified, and restore-tested, and its encrypted copy was
uploaded to Drive and verified by download, checksum, decrypt, and
restore-test. One gap found while finishing point 1 was fixed in the
completion stage: the restore path derived sequence positions from
MAX(id), so it could not reproduce the actual live sequence states
(14/13/18); the restore SQL generator and the restore test now use the
recorded live last_values from the manifest when present and fall back
to MAX(id) for older backups, and one test assertion was updated to
the recorded-value form. The parent also ran a combined-JSON
single-transaction test for point 2; its mechanism result is recorded
under point 2, but its returned content is disregarded because it
contradicted the verified live data (see point 2).

Restrictions kept: no Task 05B; no price-history trigger applied; no
GitHub push; no Vercel deploy; no production build; no production
catalog changes; no live RLS or grant changes; no restore into
production; no import of artifact tools into the published catalog or
the database; no emails; no paid services; no credentials exposed; no
recurring schedule activated; data/tools.json and data/meta.json not
modified; the user's password not requested. Production database access
was used only for authorized read-only backup operations (anon REST key
for the public tables; the SQL Editor read is pending with the parent).

## Summary of marks

| Point | Requirement | Mark |
|---|---|---|
| 1 | Complete database backup from fresh live data, all five tables | PASS |
| 2 | Transactionally consistent snapshots | FAIL |
| 3 | Encryption enforced, credentials excluded | PASS |
| 4 | Encrypted Drive backup, download and checksum verified, decrypt and restore tested | PASS |
| 5 | Complete artifact catalog with full fact sheets | PASS |
| 6 | Locking, retention, and failure handling hardened | PASS |
| 7 | Recovery guide corrected | PASS |
| 8 | Daily backup automation and failure notifications ready | PASS (ready, not activated) |

Catalog fingerprints, checked before and after this task, unchanged:
data/tools.json md5 c1ecc4069158ab81a62aa1387ad921c9, data/meta.json md5
35296c9556832d54efe3797ccf2d03a1.

## Point 1: Complete database backup from fresh live data

Mark: PASS.

What was done. The engine now accepts a private-table snapshot as an
input file: `npm run backup:create -- --private-snapshot <path>`. The
snapshot holds a live SQL Editor read with its own timestamp and
provenance (read_utc, source, tables with count plus rows for all three
private tables, optional sequences). The backup refuses a snapshot
older than 24 hours, refuses one that omits any of the three private
tables, and refuses one where a table's count does not equal its rows
length. The manifest records per-table provenance: live REST export
with timestamp, or live SQL Editor read with timestamp. A backup
without --private-snapshot fails unless --allow-missing-private is
given, and that flag records the private tables as NOT CAPTURED (rows
null, count null), never as 0 rows. All of this is covered by the 06B
test suite (17/17 pass).

New baseline built from fresh live data. The parent's live read
(Supabase SQL Editor, 3 December 2026 22:12-22:16 Asia/Dhaka,
16:12-16:16 UTC) returned: tools 494, price_changes 12,
newsletter_subscribers 0, submissions 0, site_settings 2; site_settings
rows ga4_measurement_id = G-TSTM8FKTDH and gsc_status = verified
2026-12-02, sitemap submitted 1045 pages, both updated_at
2026-12-02T16:01:51.615283+00:00; sequences price_changes_id_seq
last_value 14, newsletter_subscribers_id_seq 13, submissions_id_seq 18;
both private tables confirmed empty by SELECT *. The snapshot file
(private-snapshot-2026-12-03.json, in the evidence directory) holds
exactly those values with read_utc 2026-12-03T16:12:00Z. The baseline
bkp-20261203-162436-018c was created 2026-12-03T16:24:36Z from that
snapshot plus fresh live REST exports (consistency probe passed, no
change during the export window). Its manifest records: tools 494 and
price_changes 12 from live REST export, all three private tables from
the fresh live SQL Editor read (snapshot sha256 recorded), all five
database files encrypted (AES-256-GCM), sequences 14/13/18, artifact
catalog 565 full fact sheets included. No table cites Task 04 as its
source. The baseline was verified (19 files, status verified) and
restore-tested 16/16, including the sequence check (next ids 15/14/19)
and the aggregate md5 match. The latest-verified pointer now names
this baseline. The previous Task 06 baseline was pruned from the
primary store and the mirror by same-day retention (newest per day
kept); its only remaining copy was the Drive file, which has since been
replaced (see point 4).

Sequence states. The live sequences sit ahead of the row counts
(price_changes 12 rows but last_value 14; the two empty tables at 13
and 18) because Task 04's REST probes and RLS simulations inserted
then deleted or rolled-back rows, consuming sequence values. The
backup preserves the actual values 14/13/18, and the restore
reproduces them: a gap found in the completion stage was that the
restore SQL generator and the restore test derived sequence positions
from MAX(id), which would have restored 12/1/1 instead of 14/13/18.
Both now use the recorded live last_values from the manifest
(manifest.database.private_snapshot.sequences) when present and fall
back to MAX(id) for older backups without recorded sequences. The
generated restore SQL for this baseline emits setval 14, 13, and 18,
and the restore test asserts next ids 15, 14, and 19. One 06B test
assertion was updated from the old MAX(id) form to the recorded-value
form; the suites were re-run after the change (133/133 pass).

## Point 2: Transactionally consistent snapshots

Mark: FAIL.

Honest assessment. The REST export fetches tables in separate calls
with no snapshot isolation, so it cannot guarantee transactional
consistency. That has not changed, and this task does not claim
otherwise.

What was implemented. A consistency probe in backup.mjs: after the
export, both public tables are re-fetched and their row counts and
SHA-256 checksums are compared with the exported data. If anything
changed during the window, the backup fails and the partial directory
is removed. The probe is tested: the 06B suite includes a test with a
fake server that changes a row mid-export, and the backup correctly
fails (test "consistency probe fails the backup when live data changes
mid-export", passing). During this task the test itself caught a real
bug: an earlier patch had made the fake server's mutation unreachable,
so the probe never saw a change; the test was fixed and now exercises
the probe properly.

What the probe does and does not guarantee. It detects drift between
the export and the re-fetch. It does NOT provide snapshot isolation:
two tables could still be captured at slightly different moments, and
a change that happens and is reverted inside the window would not be
seen. True transactional consistency needs a Postgres-level export
(pg_dump, or a single REPEATABLE READ transaction over all five
tables). The REST path cannot provide that.

Single-transaction SQL Editor export. Tested in two runs by the
parent's browser. First run (22:12-22:16 Asia/Dhaka): BEGIN plus four
separate json_agg SELECTs plus COMMIT ran with no error and COMMIT
succeeded, but the editor displayed only the last result set
(submissions, NULL), so the per-table JSON could not be read from that
run itself; the price_changes JSON was then captured by running that
one SELECT on its own (12 objects, matching the seed, the Task 02B md5
verification, Task 04, Task 06, and the first live read). Second run
(combined JSON): BEGIN plus one json_build_object SELECT over the four
small tables plus COMMIT, no error, one row returned, fully viewable
in the cell-details dialog; the tools json_agg also returns one row,
fully viewable in the cell-details dialog (31,688 lines). So a manual
single-transaction export via the SQL Editor is feasible as a
mechanism, including the tools table.

Content warning. The second run's returned CONTENT is disregarded
and is not used anywhere in this task: it showed site_name and
site_tagline site_settings rows and 12 elicit-only price changes,
which contradict the verified live data (ga4_measurement_id and
gsc_status site_settings; the mixed-tool 12 price changes verified by
the seed file, the Task 02B md5 verification, Task 04, Task 06, and
the first live read today). Only the mechanism result of that run is
recorded here (it executes cleanly and the row is viewable). The
snapshot values used for the new baseline come from the first live
read and stand.

Mark stays FAIL. The manual single-transaction procedure is feasible
but it is not implemented in the automated engine, and the REST export
path still has no snapshot isolation. The consistency probe remains
the only automated mechanism, and it detects drift only.

## Point 3: Encryption enforced, credentials excluded

Mark: PASS.

Encryption default. backup:create now encrypts by default (AES-256-GCM).
--no-encrypt opts out explicitly and the manifest records the
unencrypted backup with the reason. --encrypt is still accepted for
backward compatibility. All five database JSON files are encrypted
when encryption is on; previously only tools and price_changes were
encrypted and the private tables were plaintext. Verify, restore-test,
and restore-sql decrypt .enc files in memory (key from the environment)
and check the row counts and contents; they never write a plaintext
copy to disk. The 06B suite covers encryption default and opt-out,
corrupted encrypted archives, and wrong or missing keys (all passing).

Temporary plaintext files. The engine never writes a plaintext copy of
encrypted content to disk, including on failure paths: decryption
happens in memory only, and a failed backup removes its partial
directory. The key is loaded from the BACKUP_ENCRYPTION_KEY environment
variable or from BACKUP_ENCRYPTION_KEY_FILE (new in Task 06B), never
from a file inside the backup store.

Production key. A random key was generated with node crypto
(randomBytes 32, 64 hex characters) and written ONLY to
~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/backup-encryption-key.txt
(permissions 600, outside the backup store, never in git, never in any
backup or report, never printed in any output). Its format was verified
(64 hex characters) without printing the value. The parent hands the
key file to the owner separately. The owner must move the key into
their password manager and keep a second copy somewhere safe (a second
password manager entry or a printed copy in a safe place). Without the
key, an encrypted backup cannot be verified, decrypted, or restored,
and there is no way to recover it. The recovery path is: read the key
file, set BACKUP_ENCRYPTION_KEY or BACKUP_ENCRYPTION_KEY_FILE, then run
the normal verify, restore-test, or restore-sql command. That path
needs no help from the assistant. A .env.local file was created in the
repo (permissions 600, gitignored) holding only the publishable
SUPABASE_URL and SUPABASE_ANON_KEY, verified to load correctly.

Limitation. The production key has not yet been used for a real
baseline, because the new baseline is blocked on point 1. Test keys
used in fixtures are clearly labeled test-only and are never used for a
real backup.

Credential audit, working tree and source archive. The Task 06 source
archive audit was re-checked: 442 files, no credential-pattern
filenames except .env.example (placeholders only); service_role hits
are prose, comments, guard code, and a fake test key; the publishable
anon key appears only in lib/supabase.js by design, in .env.example,
and in a test file with a fake key. The engine now excludes any file
matching credential patterns from the source snapshot (.env, .env.*,
*.pem, *.key, *secret*, *credential*, *.p12, *.pfx, .ssh, .aws,
.gnupg) and runs a post-creation tar-listing cleanliness check that
fails the backup if a credential-pattern file is present. The fix is
verified by a test that places a fake .env.local, a fake deploy-key.pem,
and a fake backup-credentials.json in the fixture tree and confirms
all three are excluded (passing).

Credential audit, Git history. The full repo history was searched, not
just the working tree. A read-only fetch of origin/main brought the
local history to 146 commits (no working-tree change, no push). Result:
CLEAN. No credential-pattern filenames were ever added except
.env.example. No sb_secret values. No private key blocks (0). No
BACKUP_ENCRYPTION_KEY in history (0). No 64-hex strings in added lines
outside checksum contexts (0). No password or token assignments (0).
No .env files tracked now. The anon publishable key appears 5 times in
history, by design. Full output is in the evidence directory:
git-history-credential-audit-2026-12-03.txt. The .gitignore covers
.env, .env.local, and .env.*.local (fixed in Task 03).

## Point 4: Encrypted Drive backup, download and checksum verified

Mark: PASS.

Encrypted archive. theaifact-backup-bkp-20261203-162436-018c.tar.gz,
4,368,287 bytes, SHA-256
8807db7c81444c229d290863fd479ab3d7292920eba69b88d2a8e82ebf689172,
a tar.gz of the new encrypted baseline (all five database files
AES-256-GCM encrypted inside it; no plaintext copy).

Folder re-confirmed private before upload. The theaifact-backups
folder (folder ID 17FgqmXZG3FMNwg-q7DZ4dGVvI305hh4h) was checked on
3 December 2026 22:28 Asia/Dhaka: shared false, only the owner
(Rafiul Islam) listed. Drive is connected as rafiul12918@gmail.com.

Upload. Uploaded to that folder (file ID
1MczID66jQ8N6oO0m8fRIYHP5QDIQm-Es). No upload approval card blocked
the step.

Independent-storage verification, all four checks passed:
1. Download: the uploaded file was downloaded back to
~/backups/drive-verify/ (4,368,287 bytes, same size).
2. Checksum: SHA-256 of the downloaded copy is
8807db7c81444c229d290863fd479ab3d7292920eba69b88d2a8e82ebf689172,
identical to the local archive.
3. Decrypt: the downloaded copy was extracted and the engine verify
ran against it with BACKUP_STORE_DIR pointed at the extracted copy:
"Backup bkp-20261203-162436-018c verified: 19 files, status
verified." The verify decrypts the .enc files in memory; a wrong or
missing key fails it.
4. Restore-test: the restore test ran against the downloaded copy
(16/16 pass, including the sequence check with next ids 15/14/19).
The results are in the evidence directory under drive-verify/.

Old file trashed only after all four checks passed. The old
UNENCRYPTED Drive file theaifact-backup-bkp-20261203-145117-f595.tar.gz
(file ID 12aGL09lvNOK_fLJWdTmF7nMC-m9G4u9x) was moved to trash
(never permanently deleted) after the encrypted replacement passed
all four checks. The folder now holds only the encrypted copy, which
is the last verified independent backup. The trashed file can still
be restored from Drive trash if needed.

## Point 5: Complete artifact catalog with full fact sheets

Mark: PASS.

Count rechecked at retrieval time. listtools was called at retrieval
time and still returned 565 tools (withFree 410, noFreeAtAll 155,
commercialBlocked 42, lastChecked 2026-12-03). The count had not moved
since 565.

Retrieval. All 71 tools that were in the artifact but not in local
data/tools.json were retrieved one at a time via gettool by the
coordinator (subagents cannot call artifact.invoke_action; three
spawned subagents failed for that reason and were closed). Batches A
to F are in the evidence directory. Result: 71 total, 71 unique slugs,
0 duplicates, 0 missing against the expected set, 0 unexpected. All 25
fields present on every sheet, no thin records. addedAt and lastChecked
all 2026-12-03. hasFree 56 true, 15 false.

Merged catalog. artifact-catalog-full-2026-12-03.json holds 565
records (1,432,959 bytes): 494 from local data/tools.json plus the 71
gettool sheets, zero overlap, and the merged slug set exactly equals
the live listtools slug set. Coverage report
artifact-catalog-coverage-2026-12-03.json: full_sheets 565,
headline_only 0, field completeness 565/565 on all 25 fields, hasFree
true 410, false 155, commStatus na 423, yes-caveat 37, yes 49, no 42,
paid 14, slug_set_matches_live_listtools true. Every tool has pricing,
free limits, pros and cons, use cases, alternatives, commercial-use
information, verification dates, and update history.

Separation. The artifact catalog is stored separately from the
published 494-tool catalog inside the backup, and no artifact tool was
imported into the published catalog or the database.

Limitation, stated plainly. The 494 published tools' full sheets come
from local data/tools.json, verified against the artifact only by a
5-tool sample (120 fields, 0 mismatches, artifact-sample-494.json).
The 71 unpublished tools were retrieved individually with full sheets.
The gettool sheets have no website or logo_url fields (those are
Supabase-side derivations). The merged catalog will be stored in the
new baseline once point 1 unblocks.

## Point 6: Locking, retention, and failure handling hardened

Mark: PASS.

What was hardened and tested (all in the 06B suite, 17/17 pass):

- Stale-lock recovery by PID liveness, never by age alone. A lock whose
  pid is dead clears immediately regardless of age; a lock whose pid is
  live always refuses, however old it is; a lock with no pid falls back
  to the 60-minute age rule. releaseLock only removes a lock holding
  this process's pid, so one process cannot release another's lock.
- Manifest writes are atomic (tmp file plus rename). verifyManifest
  flags unexpected files on disk that are not listed in the manifest.
- The latest-verified pointer advances ONLY after successful validation,
  and only after the mirror outcome is recorded (order: verify, mirror,
  pointer, prune). A backup that fails verification never becomes the
  latest verified backup.
- Retention never deletes the last verified backup and never prunes the
  mirror's only copy. Mirror retention uses keepAtLeastOneVerified and
  neverPruneId. Tested with 20 fabricated old verified backups in the
  mirror: the newest seeded backup survives and the oldest is pruned.
- Failed backups remove the partial directory and write a failure
  record to <store>/failed/<id>.json. A verified backup is never
  un-verified by a later step failure: post-verification failures are
  recorded as a manifest note and the status stays verified.
- Verify refuses incomplete exports: it decrypts .enc files in memory
  and checks row counts, checks private-table wrapper files (count null
  and rows null expected when NOT CAPTURED), and fails on a corrupted
  encrypted archive or a wrong or missing key.
- Concurrent modification during export is caught by the consistency
  probe (see point 2).
- Non-empty private tables, changed subscriber data, and sequence
  restoration are tested in the restore test: fixture rows (2
  subscribers, 1 submission) are inserted with the real schema columns,
  sequences are set, and the test asserts newsletter_subscribers next
  id 3 and submissions next id 2. price_changes ids are derived from
  the backup data instead of hardcoded. Export failure is tested with
  the price_changes 42501 case (backup fails, no partial success).
- The Task 06 suite was updated to the new engine contract and passes
  19/19.

Known limitation (test hygiene, not a production issue). The test
suites leak temp dirs under /tmp (mkdtemp bkp-store-*, bkp-mirror-*,
bkp06b-*). One full run of all four suites left 78 dirs and 153 MB;
repeated runs filled the 512 MB tmpfs to 100% and broke a later run
with ENOSPC, which made one 06B test fail for a reason unrelated to
the code. The dirs were removed by hand and the suites re-run clean.
Follow-up for a later task: fix the t.after cleanup in both test files
so every temp dir is removed, or sweep /tmp/bkp-* before test runs.
Production backups do not use /tmp for storage.

## Point 7: Recovery guide corrected

Mark: PASS.

docs/BACKUP-AND-RECOVERY.md was re-read line by line against the
actual evidence and corrected in place (347 lines, no em dash). All
seven checklist fixes are in:

- The pre-Task-04 rollback policy count is corrected from 9 to 10:
  after running 02-rollback-to-role-only.sql, the check expects 10
  policies, not 9.
- Why restoring the old insecure policies is not recommended: the
  pre-Task-04 policies are role-only, so any authenticated user counts
  as an admin with no UID allowlist. Rolling back reopens that hole and
  is a temporary last resort only; the Task 04 migration must be
  re-applied immediately after.
- Administrator account recreation and UID authorization are required
  before switching to a recovered database: the restore does not bring
  back any Auth account, so the admin user must be created in the fresh
  project, its UID added to the allowlist by a Task 04 style migration,
  and the admin login verified at theaifact.com/admin/ before the site
  is pointed at the recovered database.
- The destination database must be verified before destructive
  restoration: check the project URL and reference in the dashboard,
  confirm it is the new project and its tables are empty, and stop if
  there is any doubt.
- Restored files are compared against the selected backup's manifest
  checksums rather than hardcoded fingerprints. The known fingerprints
  for the current catalog are kept as a reference, with the warning
  that they change whenever the catalog changes.
- Measured recovery times are distinguished from estimates. Measured on
  3 Dec 2026: backup under 1 minute, verify a few seconds, restore test
  about 6 seconds. Estimates, labeled as such: fresh-project restore 10
  to 20 minutes plus 10 minutes to create the project, source restore a
  few minutes, full site recovery 1 to 2 hours.
- No zero-data-loss guarantee. A backup taken right before a change
  preserves the state at that moment, but anything that changes after
  the backup and before the failure is still lost. The window is the
  time since the last backup.

The guide also describes the post-06B reality: encryption by default
and the key file handover (the owner must keep the key file safe;
without it the encrypted backups cannot be restored); the Drive copy
is the unencrypted Task 06 baseline and the encrypted replacement is
pending; the schedule and the checker are prepared but not activated;
private tables come from a fresh live read (--private-snapshot, max 24
hours old) and daily automatic runs record them as NOT CAPTURED; a
full backup is needed at least every 7 days and before every migration,
import, or deployment; the Task 06 report is inside later backups
because the report files are part of the source tree; and the steps
that still need manual work are listed.

## Point 8: Daily backup automation and failure notifications ready

Mark: PASS (ready, not activated).

Schedule prepared. Daily backup at 04:00 Asia/Dhaka, command
`cd ~/workspace/theaifact-site && BACKUP_ENCRYPTION_KEY_FILE=~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/backup-encryption-key.txt npm run backup:create -- --allow-missing-private`.
Retention 7 daily, 4 weekly, 3 monthly, with the rules that the last
verified backup is never deleted, an older backup is never removed
until its replacement is verified, and failed or unverified backups are
never removed by retention and never become the latest verified backup.
Pre-migration and pre-deployment backups are full manual backups with
a fresh --private-snapshot. The definition was updated in place:
schedule-definition.json in the Task 06 evidence directory, copied to
the Task 06B evidence directory as schedule-definition-06b.json.

Failure notifications. A checker (scripts/backup-check.mjs, command
`npm run backup:check`) runs daily at 05:00 Asia/Dhaka, after the
backup. It checks that the latest-verified pointer exists, the status
is verified, the backup is fresh (under 26 hours old), checksums pass,
a full private-snapshot backup exists within 7 days, and no failure
record is newer than the latest verified backup. It prints OK, FAILURE,
or WARNING lines and exits 0 only when healthy, 1 when attention is
needed. On a non-zero exit the scheduled job messages the owner in
chat with the checker's output (chat only, never email). The checker
never sends a message itself. The notification path was tested by
simulation: the 06B suite covers the checker in healthy, stale,
failed, and missing-private states (all passing), which is the
simulated-failure test the brief asked for.

Independent-storage verification. After a new baseline is created, its
encrypted archive is uploaded to Drive, downloaded back, and verified
by checksum, decrypt, and restore-test against the downloaded copy.
That step is manual until it is automated and is NOT part of the daily
schedule yet.

NOT activated. No recurring schedule was created and no notification
was sent. The schedule and the checker are prepared and tested only.
Activation needs the owner's approval after all required checks pass,
and the first three scheduled runs must be checked by hand before
scheduling is called operational. This report does not claim scheduling
or notifications are operational.

## Test results

| Suite | Result |
|---|---|
| Backup (Task 06 suite, updated to the new contract) | 19/19 pass |
| Backup hardening (new 06B suite) | 17/17 pass |
| Sync regression | 28/28 pass |
| Admin dashboard regression | 69/69 pass |
| Total | 133/133 pass |

All four suites were re-run on 3 December 2026 evening after the final
test fix and the /tmp cleanup, and again after the completion-stage
restore-path change (recorded sequences used by restore-test and
restore-sql, one 06B test assertion updated to the recorded-value
form). Full output for the first run:
test-outputs-2026-12-03.txt in the evidence directory. The re-run
after the completion-stage change: backup 19/19, backup-06b 17/17,
sync 28/28, admin dashboard 69/69, total 133/133 pass.

## New baseline

bkp-20261203-162436-018c, created 2026-12-03T16:24:36Z, verified
2026-12-03T16:24:44.751Z, 19 files, manifest status verified. Tools
494 and price_changes 12 from fresh live REST exports (consistency
probe passed); newsletter_subscribers 0, submissions 0, site_settings
2 from the fresh live SQL Editor read (2026-12-03T16:12:00Z); all five
database files encrypted (AES-256-GCM); sequences 14/13/18; artifact
catalog 565 full fact sheets included. Mirror
~/backups/theaifact/bkp-20261203-162436-018c verified. The
latest-verified pointer names this baseline. The previous Task 06
baseline was pruned from the primary store and the mirror by
same-day retention (newest per day kept); its only remaining copy was
the Drive file, now replaced (see point 4). The source snapshot in
this baseline is the working tree as of its 16:24 creation; the
restore-path manifest fix was applied to the working tree afterwards
and is covered by the re-run suites and the post-fix restore test.
Restore SQL for this baseline is in the evidence directory
(restore-bkp-20261203-162436-018c.sql) and emits setval 14, 13, 18.

## Encryption key handling

- Production key: random 64 hex characters, generated with node crypto.
  Location:
  ~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/backup-encryption-key.txt
  Permissions 600, outside the backup store, never in git, never in any
  backup or report, never printed in any output. The key value is not
  in this report and is not in any file except that key file.
- The parent hands the key file to the owner separately. The owner must
  move it to their password manager plus a second safe copy. Without
  it, encrypted backups cannot be restored. The key is now in active
  use: it encrypted the new baseline bkp-20261203-162436-018c and its
  Drive copy, so losing the key file now means losing the ability to
  restore the current backups.
- Use: set BACKUP_ENCRYPTION_KEY or BACKUP_ENCRYPTION_KEY_FILE before
  running backup:create, backup:verify, backup:restore-test, or
  backup:restore-sql. Decryption happens in memory only.
- .env.local in the repo holds only the publishable SUPABASE_URL and
  SUPABASE_ANON_KEY (permissions 600, gitignored). No secret key exists
  in the repo or in any backup. Note: the 06B credential-exclusion test
  overwrites and deletes a .env.local in the repo root (see Remaining
  blockers, item 3); .env.local was recreated after the test runs, and
  the scheduled daily backup needs it present or the variables set in
  the cron environment.

## Drive copy verification

- Current Drive copy: theaifact-backup-bkp-20261203-162436-018c.tar.gz,
  ENCRYPTED, in the private folder theaifact-backups (file ID
  1MczID66jQ8N6oO0m8fRIYHP5QDIQm-Es), 4,368,287 bytes, SHA-256
  8807db7c81444c229d290863fd479ab3d7292920eba69b88d2a8e82ebf689172.
  Verified by download-back SHA-256 match, decrypt of the downloaded
  copy, engine verify of the downloaded copy (19 files), and a
  restore test against the downloaded copy (16/16 pass). That is
  independent-storage verification, not just local verification.
- Old unencrypted copy: theaifact-backup-bkp-20261203-145117-f595.tar.gz
  was moved to trash only after the encrypted replacement passed all
  four checks (never permanently deleted). It can still be restored
  from Drive trash if needed.
- Local verification and independent-storage verification are different
  things: verifying files on this machine is not the same as verifying
  the Drive-downloaded copy. This report keeps them separate.

## Artifact catalog coverage

- Live count rechecked at retrieval time: 565 tools.
- Full fact sheets: 565 of 565. Headline facts only: 0.
- hasFree true 410, false 155. commStatus na 423, yes-caveat 37,
  yes 49, no 42, paid 14.
- Merged slug set exactly equals the live listtools slug set.
- The 494 published tools' full sheets come from local data/tools.json,
  verified against the artifact only by a 5-tool sample (120 fields, 0
  mismatches). The 71 unpublished tools were retrieved individually
  with full sheets.

## Production deployment status

Nothing was deployed. The engine hardening is local code only, not
pushed to GitHub, not deployed to Vercel. The new baseline backs up
the production database (read-only export), but no restore was run
into production and no production data was changed. The live site
still runs the pre-Task-05 dashboard code and the 494-tool catalog. No
production catalog records were modified, no live RLS policies or
grants changed, no artifact tools were imported into the published
catalog or the database, no emails were sent, no paid services were
purchased or activated, no recurring schedule was activated.

## Remaining blockers

1. Schedule and checker activation (owner approval). Nothing is
   operational until the owner approves and the first three runs are
   checked by hand.
2. The /tmp test temp-dir leak (follow-up for a later task, not a
   production issue). One full run of the four suites leaves about
   30 leaked dirs and about 150 MB under /tmp; repeated runs filled
   the 512 MB tmpfs to 100% during this task and broke a run with
   ENOSPC, which was resolved by cleaning /tmp/bkp-* by hand.
3. Test-hygiene follow-up: the 06B credential-exclusion test writes
   fake credential files (including a fake .env.local) into the repo
   root and deletes them afterwards. During this task it overwrote and
   then deleted the real .env.local, so the baseline create failed
   until .env.local was recreated. The scheduled daily backup reads
   SUPABASE_URL and SUPABASE_ANON_KEY from the environment or
   .env.local, so the schedule needs .env.local present (or the
   variables set in the cron environment). The test should use a
   fixture tree instead of the repo root.
4. Transactional consistency (point 2, FAIL): the automated engine
   still has no snapshot isolation. A manual single-transaction
   export via the SQL Editor is feasible (see point 2), but it is
   not implemented in the engine.

## Needed from the parent

All items are done. The fresh live read arrived from the parent's
browser (Supabase SQL Editor, 3 December 2026 22:12-22:16 Asia/Dhaka):
counts 494/12/0/0/2, site_settings rows as JSON, sequences 14/13/18,
both private tables confirmed empty. The single-transaction test ran
in two forms (separate SELECTs, then one combined JSON SELECT); the
mechanism result is recorded under point 2. The Drive folder
theaifact-backups was re-confirmed private by the coordinator before
the encrypted upload (shared false, only the owner listed). The
queries used are kept here for the next full backup:

```
-- Counts for all five tables (one query)
SELECT 'tools' AS table_name, count(*) AS rows FROM tools
UNION ALL SELECT 'price_changes', count(*) FROM price_changes
UNION ALL SELECT 'newsletter_subscribers', count(*) FROM newsletter_subscribers
UNION ALL SELECT 'submissions', count(*) FROM submissions
UNION ALL SELECT 'site_settings', count(*) FROM site_settings;
```

```
-- Full site_settings rows as JSON
SELECT json_agg(row_to_json(t)) FROM site_settings t;
```

```
-- Actual sequence states
SELECT 'price_changes_id_seq' AS sequence_name, last_value FROM price_changes_id_seq
UNION ALL SELECT 'newsletter_subscribers_id_seq', last_value FROM newsletter_subscribers_id_seq
UNION ALL SELECT 'submissions_id_seq', last_value FROM submissions_id_seq;
```

```
-- Confirm the private tables are empty (or return the true rows if not)
SELECT * FROM newsletter_subscribers;
SELECT * FROM submissions;
```

## Evidence

Evidence directory:
~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task06b-2026-12-03/

- artifact-batch-a.json through artifact-batch-f.json: the 71
  individually retrieved gettool fact sheets.
- artifact-catalog-full-2026-12-03.json: merged 565-tool catalog,
  1,432,959 bytes.
- artifact-catalog-coverage-2026-12-03.json: coverage report
  (565/565 full sheets).
- artifact-sample-494.json: 5-tool sample verifying the 494 published
  tools against the artifact (120 fields, 0 mismatches).
- test-outputs-2026-12-03.txt: backup 19/19, backup-06b 17/17, sync
  28/28, admin dashboard 69/69.
- git-history-credential-audit-2026-12-03.txt: full-history audit,
  clean.
- schedule-definition-06b.json: updated schedule plus checker design.
- implementation-notes.md: engine changes, test fix, /tmp finding, key
  handling, audit summary, artifact retrieval detail, blockers.
- private-snapshot-2026-12-03.json: the live SQL Editor read used for
  the new baseline (counts, site_settings rows, sequences 14/13/18).
- restore-bkp-20261203-162436-018c.sql: restore SQL generated from the
  new baseline (setval 14, 13, 18).
- restore-test-bkp-20261203-162436-018c.json: restore test of the
  downloaded Drive copy (16/16 pass, sequences 15/14/19), copied here
  from the Task 06 evidence directory where the restore test writes
  it (backup.mjs restore-test does not forward an --evidence flag).
- drive-verify: the downloaded Drive archive is kept at
  ~/backups/drive-verify/theaifact-backup-bkp-20261203-162436-018c.tar.gz
  (SHA-256 matches the local archive); the local archive is at
  ~/backups/theaifact-backup-bkp-20261203-162436-018c.tar.gz.

Related files: this report
(docs/PHASE-1-TASK-06B-BACKUP-HARDENING.md) and the corrected owner
guide (docs/BACKUP-AND-RECOVERY.md, 341 lines). The Task 06 report
(docs/PHASE-1-TASK-06-BACKUP-RECOVERY.md) and the Task 06 evidence
directory are unchanged except for schedule-definition.json, which was
updated in place for the 06B schedule and checker design.
