# Backup and Recovery Guide (The AI Fact)

Written in plain language for the site owner. No technical background is
needed to follow the steps, but the database restore and the admin-access
recovery need care. When in doubt, ask the assistant before running a
restore: a restore done in the wrong place can delete live data.

## What is backed up

Every backup holds:

- The live database tables: tools (494 tools, all columns), price_changes
  (12 records), newsletter_subscribers, submissions, and site_settings.
  The subscriber and submission tables are empty today (0 rows live), and
  each backup records a live read of them at backup time, with the read
  timestamp in the manifest, so a later backup shows the true counts if
  subscribers arrive. A complete pg_dump backup captures all five tables
  itself in one transaction, so it needs no separate live read. A backup
  never writes down 0 rows for a table it did not read: a partial backup
  records the private tables as NOT CAPTURED, never as 0 rows.
- The database schema: table definitions, constraints, indexes, the 12
  RLS policies, the grants, and the migration files, including the
  pending price-history trigger that has NOT been applied.
- The local catalog files: data/tools.json, data/meta.json, and
  data/sync-approvals.json.
- The whole website source code as it is right now, including work that
  has not been pushed to GitHub yet (the Task 03 sync work and the Task 05
  dashboard work, plus the Task 06, Task 06B, and Task 06C backup work).
  The backup does NOT include node_modules or build output, which are
  rebuilt from the code. It also never includes .env files, private keys,
  secrets, or credential files: those are excluded from the source snapshot
  and the snapshot listing is checked after creation.
- A snapshot of the artifact catalog (565 tools, complete fact sheets).
  The published catalog (494 tools) and this artifact snapshot are kept
  separate inside the backup. The 71 extra tools in the artifact are not
  published on the live site. Each tool in the snapshot has its full fact
  sheet: pricing, free limits, pros and cons, use cases, alternatives,
  commercial-use information, verification dates, and update history.
  Provenance: the 494 published tools come from the local catalog file
  data/tools.json (verified against the artifact by a 5-tool sample, 120
  fields, 0 mismatches); the 71 unpublished tools were retrieved one at a
  time from the artifact with gettool, each with its full fact sheet, and
  checked against a fresh listtools count at retrieval time (565 tools).
  No tool in the snapshot was invented and none was imported into the
  published catalog or the database.

## Complete backups and partial backups

Not every backup holds everything. There are two kinds, and they must
never be confused:

- A COMPLETE backup holds all five tables from fresh live data. Since
  4 Dec 2026 the complete backup is a pg_dump export
  (backup:create -- --pg-dump): a single transactionally consistent
  dump of all five tables, with schema, policies, grants, and sequence
  states, verified by an isolated restore. Its manifest says
  completeness "complete" and export_method "pg_dump". Only a complete
  backup is a full recovery point for the database. The older method
  (tools and price_changes by live REST export, and
  newsletter_subscribers, submissions, and site_settings by a live SQL
  Editor read no more than 24 hours old) is still supported as a
  fallback when pg_dump cannot run.
- A PARTIAL backup holds only tools and price_changes (the public
  tables). Its private tables are recorded as NOT CAPTURED, never as 0
  rows. Its manifest says completeness "partial". A partial backup is
  enough to restore the published catalog, but it cannot restore
  subscriber, submission, or settings data. A partial backup never
  replaces the latest complete backup: the engine keeps separate
  pointers (latest-complete, latest-partial, latest-drive-verified) and
  retention protects the latest complete backup and the latest verified
  Drive copy, never deleting either.

Protected recovery points (Task 08, Stage 1, Correction 5): a backup
that must survive retention even after the pointers move on is listed
by id in hidden_files/backups/protected-recovery-points.json, a file
that lives in the workspace (not /tmp) so it survives VM replacements.
Retention reads that file at both entry points (the prune after a
backup create, and the prune CLI) and never deletes a listed id. The
designated pre-release recovery point bkp-20261204-160032-88d1 is in
the list. When the Stage 1 backup is created, add its id to the list
before the next prune runs, or the new point has only pointer
protection. A malformed list file stops pruning rather than pruning
without it: prune refuses to remove anything, and a backup create
skips retention for that run and logs a warning.

Why partial backups exist: a partial backup is what the daily run
produces only when pg_dump cannot run (the REST export cannot capture
the private tables unattended). Since 4 Dec 2026 the daily 04:00 run,
once activated, is the complete pg_dump workflow, so it produces a
complete backup every day. A partial backup is still possible if the
pg_dump path fails and the run falls back to --allow-missing-private;
that is a degraded state, not the design, and the daily checker
reports it. Until the pg_dump schedule is activated, take a complete
pg_dump backup by hand at least every 7 days, and before every
migration, import, or deployment. The daily checker warns when the
newest full backup is more than 7 days old. The recovery point for a
full database restore is always the latest COMPLETE backup, never the
latest backup overall: check the manifest's completeness field before
choosing a backup to restore from.

What is NOT backed up: Supabase Auth accounts and passwords. A table
export cannot restore a login account. Admin access recovery is a
separate procedure below.

## Encryption and the key file

Since Task 06B, backups are encrypted by default (AES-256-GCM). Every
database file in the backup is encrypted, including the private tables.
Since Task 06C, the off-machine archive uploaded to Drive is itself
encrypted as a whole (an AES-256-GCM .tar.gz.enc file), so the archive
is opaque, not just the database files inside it. The encryption key is
NOT in any backup, NOT in any report, and NOT in git. It lives in one
operational file only:

- ~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/backup-encryption-key-2026-12-03.txt

That is the CURRENT key (created 3 Dec 2026 in Task 06C). The previous
key file, backup-encryption-key.txt, was RETIRED on 3 Dec 2026 and
renamed to backup-encryption-key-RETIRED-2026-12-03.txt. The old key
was visible in a screenshot shared in chat, so it is treated as
potentially exposed and must never be used for a new backup. It is kept
only because the old backup copy still sitting in Drive trash depends
on it; once that trashed copy is gone, the retired key file can be
deleted too. Do not use the retired key for any new backup.

A recovery copy of the CURRENT key is in the owner's private Google
Drive folder "theaifact-key-recovery" (file
backup-encryption-key-2026-12-03.txt, separate from the theaifact-backups
folder that holds the backup archives). The recovery path: the owner
opens that Drive file and copies the key into their password manager
plus a second safe copy. The VM copy above is the operational copy the
schedule reads; the Drive copy is the recovery copy, which the owner may
delete after saving it in their password manager. Tradeoff, stated
plainly: the Drive copy sits in the owner's own Drive, separate from the
backup archives, and is a recovery convenience, not the primary store.
If both the VM copy and the Drive copy are lost, the encrypted backups
cannot be restored: there is no other way to recover the key.

Each backup manifest records a key_fingerprint: the SHA-256 of the key
bytes. It names which key decrypts that backup without recording the
key value. To check a key file matches a backup, hash the file's 64 hex
characters (decoded to bytes) and compare with the manifest's
encryption.key_fingerprint. The protected directory holds a README with
the exact command. If the fingerprint does not match, that key file does
not decrypt that backup: do not force it, and do not guess another key.

To use the key, set it in the environment before running a backup
command, or point at the file:

```
export BACKUP_ENCRYPTION_KEY_FILE=~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/backup-encryption-key-2026-12-03.txt
```

Verify, restore-test, and restore-sql need the key too, because they
decrypt the database files in memory to check them. They never write a
plaintext copy to disk. If you run one of those commands without the
key, it fails with a clear message instead of silently skipping the
encrypted files. The engine refuses --no-encrypt when the private
tables hold rows: an unencrypted backup must never hold private
information. --no-encrypt is allowed only when the private tables are
verifiably empty, and even then the manifest records the reason; do not
upload an unencrypted backup to shared storage.

## Where backups are stored

- Primary copy: ~/workspace/goals/ai-tools-facts-directory/backups/
  Each backup is a folder named like bkp-20261204-041814-cba4, with a
  manifest.json file inside it.
- Second copy: ~/backups/theaifact/ (the same folders, verified by
  checksum after copying). This is outside the goal workspace but on the
  same machine. Retention prunes the mirror with the same plan as the
  primary store but never removes the mirror's only verified copy.
- Off-machine copy: Google Drive, private folder theaifact-backups.
  Drive is connected. The copy currently on Drive is the encrypted
  whole-archive of the latest verified complete baseline
  (bkp-20261204-041814-cba4, file
  theaifact-backup-bkp-20261204-041814-cba4.tar.gz.enc, 3,384,114
  bytes, SHA-256
  2c58c75b6b52791b2e1988196525cd6cda221a192da6933d87a1e0b2e65db93c,
  Drive file ID 1qacgU0iQy_e4w2x3R7eZ0RCON58mTm-f, uploaded
  2026-12-04T04:25:34Z), verified by downloading it back, checking
  the SHA-256 checksum, decrypting the downloaded copy, and running
  the restore test against the downloaded copy (10/10 checks pass).
  The previous Drive copy (bkp-20261203-173715-6cbd) was moved to
  trash only after that verification passed, never before; it can
  still be restored from Drive trash if needed. The Drive copy is
  an encrypted archive (.tar.gz.enc), not a plain .tar.gz: the whole
  archive is opaque, and it is decrypted with the current key before
  any verification or restore.

Never commit a backup to GitHub. Database dumps and subscriber data must
never go into the public repo. Never put the encryption key file in a
backup, in git, or in any report.

## How to create a manual backup

The complete backup is a pg_dump export. From the site folder, run:

```
cd ~/workspace/theaifact-site
export BACKUP_ENCRYPTION_KEY_FILE=~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/backup-encryption-key-2026-12-03.txt
export BACKUP_PG_SSLROOTCERT=~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/supabase-prod-ca-2021.crt
npm run backup:create -- --pg-dump
```

It connects as the backup_reader role (password in the 0600 .pgpass
file, never on a command line), dumps all five tables in one
transaction with --enable-row-security, verifies the dump by restoring
it into an isolated database, and writes the encrypted backup with its
manifest. It takes under a minute. It prints the backup ID (like
bkp-20261204-041814-cba4). Keep that ID.

The TLS certificate is verified against Supabase's own root CA
(prod-ca-2021.crt), stored at
hidden_files/backups/supabase-prod-ca-2021.crt. The system CA bundle
does NOT work for Supabase: Supabase signs its database certificates
with its own private root (Supabase Root 2021 CA), which is not in the
public bundle. Do not use sslmode below verify-full for a live
connection. The .pgpass file lives at
hidden_files/backups/.pgpass-backup-reader (mode 0600); it is the only
place the backup_reader password is stored, and it is never in git, in
a backup, or in a report.

Fallback method (REST export plus a live private snapshot), for when
pg_dump cannot run. From the site folder, run a FULL backup (with a
fresh live read of the private tables):

1. In the Supabase dashboard, open the SQL Editor and run a live read:
   counts for all five tables, the full site_settings rows as JSON, and
   confirmation that newsletter_subscribers and submissions are still
   0 rows (or the true counts if they have grown). Save the result as a
   snapshot file with its read timestamp. The snapshot must be no more
   than 24 hours old or the backup refuses it.
2. Run:

```
cd ~/workspace/theaifact-site
export BACKUP_ENCRYPTION_KEY_FILE=~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/backup-encryption-key-2026-12-03.txt
npm run backup:create -- --private-snapshot=<path to the snapshot file>
```

It fetches the live tables, re-fetches them to check nothing changed
during the export (the consistency probe), snapshots the source code,
writes a manifest with checksums for every file, verifies the backup,
copies it to the second location, and cleans up old backups. It takes
under a minute (measured, 3 Dec 2026). It prints the backup ID (like
bkp-20261204-041814-cba4). Keep that ID.

The command needs the Supabase URL and the publishable anon key. They
are read from the environment or from .env.local in the site folder,
the same way the sync script reads them. No secret key is used anywhere.

A backup without --private-snapshot fails unless --allow-missing-private
is given. That flag is for the daily automatic run only: it records the
private tables as NOT CAPTURED, never as 0 rows. Do not use it for a
manual backup; take the live read instead.

Take an extra FULL backup before every database migration, before every
catalog import, and before every production deployment. The daily
automatic backup and the daily checker are prepared but NOT turned on
yet; until they are, manual backups are the only ones that happen.

## How to verify a backup

```
cd ~/workspace/theaifact-site
export BACKUP_ENCRYPTION_KEY_FILE=~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/backup-encryption-key-2026-12-03.txt
npm run backup:verify -- --latest
npm run backup:list
```

The verify command recomputes every checksum, flags any file that is
present but not listed in the manifest, and re-checks the row counts,
decrypting the database files in memory. It prints "verified" when the
backup is good. A backup that fails verification is never used, and it
never replaces the last good backup. The daily checker
(`npm run backup:check`) does the same verification plus freshness
checks and the separate complete / partial / Drive-verified pointer
checks; it exits 0 only when everything is healthy.

To verify a Drive copy, use the engine's verify-archive command,
which works for pg_dump backups since Task 08B (5 Dec 2026): it
branches on the backup's export method and, for a pg_dump backup,
runs the stored-dump check plus the full isolated restore instead
of the per-table JSON count check. It was verified end to end on
backup bkp-20261205-031758-0b28 (exit 0, "Archive verified, 15
files, status verified, completeness complete", and the restore
test against the extracted copy 10/10). The manual four-step
procedure below is the equivalent check by hand: download the
.tar.gz.enc archive, compare its SHA-256 with the checksum
recorded for that backup (in the archive sidecar .json file and in
the latest-drive-verified pointer), decrypt it with the
decrypt-file helper in the Task 06C evidence dir (it reads the key
from BACKUP_ENCRYPTION_KEY_FILE and never prints it) and confirm
the inner tar SHA-256 matches the sidecar, then extract it and run
the restore test against the extracted copy:

```
cd ~/workspace/theaifact-site
export BACKUP_ENCRYPTION_KEY_FILE=~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/backup-encryption-key-2026-12-03.txt
node ~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task06c-2026-12-03/decrypt-file.mjs <downloaded .tar.gz.enc path> <output .tar.gz path>
sha256sum <output .tar.gz path>
mkdir /tmp/drive-verify-extract && tar -xzf <output .tar.gz path> -C /tmp/drive-verify-extract --no-same-owner
node scripts/backup-restore-test.mjs --backup=<id> --store=/tmp/drive-verify-extract
```

The archive is decrypted in memory by the helper; never leave a
decrypted copy lying around, and delete the extracted copy after the
restore test passes. For an older REST backup only, the engine's
verify-archive command works (it decrypts the downloaded .enc file,
checks its inner checksum against the sidecar, extracts it, and
verifies the manifest and counts). Only after all four checks pass
should the backup be marked Drive-verified (backup:mark-drive-verified)
and the previous copy retired.

## How to recover missing catalog data

If data/tools.json or data/meta.json on the computer is damaged or lost:

1. Find the latest verified backup ID with `npm run backup:list`.
2. Copy the file back from the backup:
   `cp ~/workspace/goals/ai-tools-facts-directory/backups/<id>/catalog/tools.json ~/workspace/theaifact-site/data/tools.json`
   Do the same for meta.json and sync-approvals.json if needed.
3. Check the copy matches the selected backup, not a hardcoded
   fingerprint: compare the copied files against the checksums listed
   in that backup's manifest.json (the entries for catalog/tools.json
   and catalog/meta.json), or run `npm run backup:verify -- --latest`.
   The known fingerprints for the current 494-tool catalog are
   tools.json c1ecc4069158ab81a62aa1387ad921c9 and meta.json
   35296c9556832d54efe3797ccf2d03a1, but those change whenever the
   catalog changes, so the manifest of the backup you restore from is
   the authority, not a number written in this guide.

This restores the published 494-tool catalog. The 71 unpublished
artifact tools are not in these files; they live in the artifact
snapshot inside the backup.

## How to recover the application database

Use this when the live database is damaged or lost. Do it in a FRESH
Supabase project, never on the live project. A restore is destructive:
it replaces the target database, so running it on production would
delete live data. A production restore is done only with the owner's
explicit approval, never unattended.

The recovery method depends on the backup. A pg_dump backup (every
complete backup since 4 Dec 2026, including the current recovery point
bkp-20261204-041814-cba4) is restored with pg_restore. The old
REST-based restore (generate a .sql file from per-table JSON files
with backup-restore-sql.mjs and paste it into the SQL Editor) is
SUPERSEDED for pg_dump backups: it cannot read a pg_dump backup,
because a pg_dump backup holds a single dump file, not per-table JSON
files. The REST method is kept only as a fallback for older REST
backups (those created before 4 Dec 2026). Do not try to generate a
restore SQL file from a pg_dump backup; it will fail.

First, choose the backup. It must be a COMPLETE backup (manifest
completeness "complete", export_method "pg_dump"), not a partial one:
a partial backup has no private-table data to restore. Use
`npm run backup:list` and read the manifest of the backup you choose.
The latest verified COMPLETE backup is the recovery point; the latest
backup overall may be a partial one. The current verified recovery
point is bkp-20261204-041814-cba4.

What you need before you start (roles and dependencies):

- pg_dump, pg_restore, and psql, version 17 or newer. The backup
  client is 17.12; a pg_restore older than the dump's server version
  may refuse the dump.
- A PostgreSQL 17 server for the isolated restore (the binaries are
  at /home/pgtest/pgserver/usr/lib/postgresql/17/bin/; if they are
  missing after a VM replacement, re-run restore-pg-server.sh first).
- The current encryption key file
  (hidden_files/backups/backup-encryption-key-2026-12-03.txt). It
  decrypts the archive and the dump inside it. Without it, the
  encrypted backup cannot be restored.
- The Supabase Root 2021 CA certificate
  (hidden_files/backups/supabase-prod-ca-2021.crt) if you connect to a
  live Supabase database: live connections use sslmode=verify-full
  against that CA, never the system bundle.
- The restore database must have a service_role role (NOLOGIN)
  created BEFORE pg_restore runs. The dump carries GRANTs to
  Supabase's service_role, and pg_restore fails without it. Create it
  with: CREATE ROLE service_role NOLOGIN;
- The backup_reader role must exist in the target database, because
  the restored RLS policies reference it (three SELECT-only policies
  on newsletter_subscribers, submissions, and site_settings). In a
  fresh Supabase project it does not exist yet: create it with the
  revised migration (hidden_files/backups/task06c-point2-revision-2026-12-04/revised-migration.sql),
  which creates the role and the three policies. Do not create it with
  extra privileges.
- The dump is transactionally consistent (a single pg_dump
  transaction) and was taken with --enable-row-security, so RLS is
  honoured during the export: the dump holds exactly the rows the
  backup_reader role is allowed to read.

The recovery, step by step:

1. Obtain the encrypted whole-archive for the chosen backup: from
   Google Drive (the private theaifact-backups folder), or from the
   local copy (~/backups/theaifact-backup-<id>.tar.gz.enc), or from
   the mirror. Verify its SHA-256 against the checksum recorded for
   that backup (in the archive sidecar .json file and in the
   latest-drive-verified pointer). If the checksum does not match, do
   not use that copy; try another copy.
2. Decrypt the archive with the current encryption key, using the
   decrypt-file helper (it reads the key from
   BACKUP_ENCRYPTION_KEY_FILE and never prints it):
   ```
   export BACKUP_ENCRYPTION_KEY_FILE=~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/backup-encryption-key-2026-12-03.txt
   node ~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task06c-2026-12-03/decrypt-file.mjs <archive .tar.gz.enc path> <output .tar.gz path>
   ```
   Confirm the inner tar SHA-256 matches the sidecar. Then extract it:
   ```
   mkdir /tmp/recover-extract && tar -xzf <output .tar.gz path> -C /tmp/recover-extract --no-same-owner
   ```
   The extracted backup holds database/pg-dump.dump.enc (the encrypted
   dump). Decrypt that file the same way to get the plain .dump file,
   or let the restore test do it. Delete every decrypted copy after
   the restore is done; never leave a plaintext dump on the machine.
3. Restore the dump into an ISOLATED PostgreSQL 17 database first and
   verify it. This is the staging check, and it is required before any
   production restore. The engine's restore test does it for you:
   ```
   cd ~/workspace/theaifact-site
   export BACKUP_ENCRYPTION_KEY_FILE=~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/backup-encryption-key-2026-12-03.txt
   node scripts/backup-restore-test.mjs --backup=<id> --store=/tmp/recover-extract
   ```
   It must report 10 passed, 0 failed: checksums, the dump decrypts
   and parses (63 objects, 5 tables, 3 sequence sets), counts match
   the manifest (tools 494, price_changes 12, newsletter_subscribers
   0, submissions 0, site_settings 2), content fingerprints match the
   live reference, sequence states match (14/13/18), the policy count
   matches (12), the backup_reader SELECT grants match (8), and the
   backup_reader write probe is denied in the restored database. If
   any check fails, stop: the backup is not safe to restore.
   To restore by hand instead, create the service_role role in a fresh
   local database, then run pg_restore -d <database>
   <decrypted .dump file>.
4. Only after the isolated restore passes, restore into the
   production target, and only with the owner's explicit approval.
   Create a FRESH Supabase project (any region, free plan is enough).
   This is the STAGING project: the recovered database lives here
   first, and nothing is pointed at it until it is verified. Before
   running anything destructive, verify the destination: check the
   project URL and reference in the dashboard and confirm it is the
   new project, not the live one, and that its tables are empty or the
   project is brand new. If there is any doubt, stop and check again.
5. In the fresh project, create the backup_reader role and the
   service_role role (see "What you need" above), then restore the
   dump into it with pg_restore, connecting to the project's direct
   host with its database password (set at project creation; never the
   anon key). The dump recreates the tables, the 12 RLS policies, the
   grants, and loads all 494 tools, the 12 price changes, the 2
   settings rows, and any subscriber and submission rows the backup
   captured (0 today; check the counts in the manifest of the backup
   you used).
6. Check the counts after the restore: tools 494, price_changes 12,
   newsletter_subscribers and submissions as recorded in the manifest,
   site_settings 2. Check the sequences: price_changes_id_seq 14,
   newsletter_subscribers_id_seq 13, submissions_id_seq 18 (next ids
   15/14/19). Check the policy count is 12 and the backup_reader
   SELECT grants are 8.
7. Recreate the administrator account in the STAGING project BEFORE
   pointing anything at it. The restore does not bring back any Auth
   account: create the admin user in the staging project
   (Authentication, Add user; sign-up is off, so only the dashboard can
   add one), then add that user's ID to the admin allowlist in the RLS
   policies with a small migration in the Task 04 style.
8. STAGING VERIFICATION IS REQUIRED BEFORE CUTOVER. With the site still
   pointing at the live (or broken) database, verify the recovered
   database in staging first: sign in at the admin page against the
   staging project and confirm the dashboard loads with the right counts
   (494 tools, 354 free, 140 no free, 41 commercial-blocked, the
   subscriber and submission counts from the manifest, 12 price
   changes). Confirm the public catalog reads work from the staging
   project. Do NOT point the site at the recovered database until the
   admin login works on it in staging. If the admin login fails in
   staging, stop: the recovery is not complete, and cutting over would
   leave the site without an admin.
9. Only after staging verification passes, point the site at the new
   project: update SUPABASE_URL and SUPABASE_ANON_KEY in the Vercel
   project settings and in lib/supabase.js, then redeploy. Until that is
   done, the site still talks to the old database.

The pg_dump restore was tested on 4 Dec 2026 against an isolated
local database and against the downloaded Drive copy: counts, content
fingerprints, sequences, policies, and grants all matched, and the
backup_reader write probe was denied in the restored database (10
passed, 0 failed each time). The restore test is re-run against each
new baseline.

Fallback for older REST backups only: for a backup created before
4 Dec 2026 (REST export plus a live private snapshot), generate the
restore file with backup-restore-sql.mjs --backup=<id>, which writes
restore-<id>.sql into the protected directory (mode 700) and refuses
to run if the backup fails verification. Paste the whole file into the
SQL Editor of the fresh staging project and run it. It recreates the
tables, the 9 RLS policies that existed before the backup_reader
migration, the grants, and loads the data. Treat the .sql file as
sensitive: it is a plaintext file holding complete database content.
Keep it in the protected directory only, never in an evidence
directory, a backup store, or git. Delete it after use, or store it
encrypted (the protected directory README explains how). Do not email
it, do not upload it to shared storage, and do not leave a plaintext
copy on the machine after the restore is done.

## How to recover source code

1. Find the latest verified backup ID with `npm run backup:list`.
2. Extract the snapshot into a new folder:
   ```
   mkdir ~/theaifact-recovered
   tar -xzf ~/workspace/goals/ai-tools-facts-directory/backups/<id>/source/source-snapshot.tar.gz -C ~/theaifact-recovered
   ```
3. The folder is a complete copy of the site as it was at backup time,
   including uncommitted work and the .git history. Check that the
   Task 05 files (components/AdminDashboard.jsx, lib/admin-utils.js)
   are there, then move it into place or copy the files you need.

The Task 06 report (docs/PHASE-1-TASK-06-BACKUP-RECOVERY.md), the
Task 06B report (docs/PHASE-1-TASK-06B-BACKUP-HARDENING.md), and the
Task 06C report (docs/PHASE-1-TASK-06C-FINAL-BACKUP-ACCEPTANCE.md) are
part of the source tree, so any backup taken after they were written
contains them inside its source snapshot.

## How to recover administrator access

First, know the limit: no backup holds a password or an Auth account.
If the admin login stops working, the backup cannot fix it. Do this:

1. Open the Supabase dashboard (sign in with GitHub, account imrafiul),
   go to the theaifact project, then Authentication, then Users.
2. Open the admin user and use the password reset option. Follow the
   email link to set a new password, then sign in at theaifact.com/admin/.
3. If the admin account itself is gone (deleted, or the email is no
   longer accessible): create a new user from the dashboard's Add user
   button (sign-up is off, so only the dashboard can add one). Then the
   new user's ID must be added to the admin allowlist in the RLS
   policies. That is a small migration, in the same style as the Task 04
   migration file, and it needs a developer to write and apply it. The
   backup cannot do it on its own.

## How to roll back a failed migration

1. Stop. Do not run anything else against the live database.
2. Take a backup first if the database is still readable
   (`npm run backup:create` with a fresh --private-snapshot). If it is
   not readable, use the last verified backup.
3. For a permissions migration, the rollback file is in the backup:
   database/migrations/02-rollback-to-role-only.sql restores the
   pre-Task-04 policies and grants. Run it in the SQL Editor as one
   transaction, then verify: the pre-Task-04 policy set has 10 policies
   (not 9), with counts 494/12/0/0/2.
4. Restoring the old policies is NOT recommended except as a last
   resort. The pre-Task-04 policies are role-only: any authenticated
   user counts as an admin, with no UID allowlist. Rolling back reopens
   that hole. If you must roll back to get the site working again, treat
   it as temporary: re-apply the Task 04 security migration (the UID
   allowlist) as soon as the immediate problem is fixed, and verify the
   12 policies (9 Task 04 plus 3 backup_reader SELECT), the grants, and
   the admin-only probes afterwards.
5. For a data problem, do NOT repair the live database by hand. Restore
   the last verified backup into a FRESH project (see "How to recover
   the application database"), verify it, recreate the admin account and
   authorize its UID, then point the site at the fresh project.
   Repairing live rows by hand is how the Task 02B corrections happened,
   and it needs a field-by-field check afterwards.

## The off-machine copy

Google Drive is connected, and the private folder theaifact-backups
exists. The copy currently on Drive is the encrypted whole-archive of
the latest verified complete baseline (bkp-20261204-041814-cba4, file
theaifact-backup-bkp-20261204-041814-cba4.tar.gz.enc, 3,384,114 bytes,
SHA-256 2c58c75b6b52791b2e1988196525cd6cda221a192da6933d87a1e0b2e65db93c,
Drive file ID 1qacgU0iQy_e4w2x3R7eZ0RCON58mTm-f, uploaded
2026-12-04T04:25:34Z), verified by downloading it back and checking
the SHA-256 checksum, decrypting the downloaded copy, and running the
restore test against the downloaded copy (10/10 checks pass,
including the sequence states 14/13/18, next ids 15/14/19). The
previous Drive copy (bkp-20261203-173715-6cbd) was moved to trash only
after that verification passed (never permanently deleted); it can
still be restored from Drive trash if needed.

To verify a Drive copy yourself: download the .tar.gz.enc archive,
compare its SHA-256 with the checksum recorded for that backup (in the
archive sidecar .json file and in the latest-drive-verified pointer),
then use the engine's verify-archive command (which works for
pg_dump backups since Task 08B, 5 Dec 2026) or decrypt and
restore-test the extracted copy by hand as in "How to verify
a backup". The archive is decrypted
with the current key; never extract it by hand and never leave a
decrypted copy lying around. Uploads ask the owner for approval first.
A separate private folder, theaifact-key-recovery, holds the recovery
copy of the current key file only, never a backup archive. Until
unattended Drive uploads are supported, the owner is asked for
approval for an encrypted off-machine backup at least weekly and
before major database changes.

## What still needs a person

- Taking a FULL pg_dump backup at least every 7 days and before
  every migration, import, or deployment. The daily 04:00 run is
  ACTIVE (since 4 Dec 2026) and is a complete pg_dump backup; it
  runs a mandatory environment preflight first (Task 08B, 5 Dec
  2026), which checks the PostgreSQL client, the server binaries,
  the .pgpass file, the encryption key, the TLS CA, database
  connectivity, storage, and the lock, and restores missing
  PostgreSQL tools unattended with the verified scripts when it
  can. The Drive upload step stays manual.
- Approving the Drive upload (weekly, and before major database
  changes). The Drive upload step stays manual even after
  activation, because uploads ask the owner on an approval card
  and an unattended run cannot approve its own upload.
- Any database restore (choose a COMPLETE backup, verify the destination
  is a fresh project, run it, verify admin access in staging, then point
  the site at it).
- Admin access recovery (password reset, or a new user plus a migration).
- Pointing the site at a recovered database (Vercel settings plus a
  redeploy).
- Keeping the encryption key file safe (password manager plus a second
  copy). The current key file is
  backup-encryption-key-2026-12-03.txt, with a recovery copy in the
  private Drive folder theaifact-key-recovery. If both copies are lost,
  the encrypted backups cannot be restored. The retired old key file
  must not be used for new backups.

## Recovery time and data loss

Measured on 3 Dec 2026 (actually timed during Task 06):

- Creating a backup: under 1 minute. Verifying one: a few seconds.
- Testing a restore in an isolated database: about 6 seconds for a
  REST backup (16 checks) and a few seconds for a pg_dump backup
  (10 checks).
- Restoring the database into a fresh Supabase project by hand:
  about 10 to 20 minutes, plus about 10 minutes to create the project.
  (Estimate, not measured: no live fresh-project restore has been
  timed end to end yet.)
- Restoring source code: a few minutes. (Estimate.)
- Full site recovery (fresh database, new keys, redeploy): 1 to 2 hours,
  mostly waiting on the deploy. (Estimate, not measured.)
- Data loss window: up to 24 hours of catalog and admin changes if the
  last COMPLETE backup is a day old. Once the daily pg_dump schedule is
  activated, the private tables are captured by the daily complete
  backup too, so the window for them is also up to 24 hours. Until the
  schedule is activated, no complete backup runs on its own, so a
  complete backup a week old leaves up to 7 days of private-table
  changes (subscribers, submissions, settings) uncovered. A backup taken
  right before a migration, import, or deploy preserves the state at
  that moment, so the change itself is covered, but anything that
  changes after the backup and before the failure is still lost. A
  restore from a PARTIAL backup recovers the catalog only; subscriber,
  submission, and settings rows after the last complete backup are not
  in it. No backup can guarantee zero data loss; the window is the time
  since the last backup of the kind that holds the data you need. The
  honest recovery point is the latest verified COMPLETE backup (check
  its manifest), and for the private tables it is the read_utc recorded
  in that manifest (for a pg_dump backup, the dump itself is the read).
- Cost: $0 extra. The backup uses the existing free Supabase project,
  local disk, and the owner's existing Google Drive. Storage per backup
  is about 5 MB; seven daily plus four weekly plus three monthly backups
  is about 70 MB.
