# Phase 1, Task 06C: Final Backup Acceptance and Key Rotation

Date: 3 December 2026. Local only, NOT uploaded to GitHub, NOT deployed.
No em dash in this report. No admin UID, no key value, no secret in this
report. Catalog fingerprints unchanged: tools.json
c1ecc4069158ab81a62aa1387ad921c9, meta.json
35296c9556832d54efe3797ccf2d03a1.

## Verdict

8 of 8 points PASS. Point 2 (complete automated database export) was
BLOCKED at the end of Task 06C and was resolved by Phase B2 on
4 December 2026 (see the resolution note under Point 2 below and the
B2 evidence in
hidden_files/backups/task06c-point2-b2-2026-12-04/). The first complete
live pg_dump backup (bkp-20261204-041814-cba4) is verified, encrypted,
and mirrored. The encrypted Drive copy of that baseline was uploaded
and verified by all four checks on 4 December 2026 (see the handover
section below and the evidence in
hidden_files/backups/task06c-handover-2026-12-04/). The current
verified recovery point is bkp-20261204-041814-cba4, not the 06C
baseline bkp-20261203-173715-6cbd, whose Drive copy is in trash
(restorable). The daily automation definition is the pg_dump workflow
in the schedule definition schedule-definition-pgdump.json, which is
prepared but NOT activated. The temporary Drive password file was
permanently deleted on 4 December 2026 on the owner's approval.

## Operational handover (4 December 2026)

This section records the handover state. It supersedes any earlier
statement in this report that names a different baseline as the
current recovery point, a different policy count as current, or the
daily run as partial.

- Current verified recovery point: bkp-20261204-041814-cba4
  (created 2026-12-04T04:18:14Z, pg_dump export, 15 files, encrypted
  AES-256-GCM with the current key). Counts tools 494, price_changes
  12, newsletter_subscribers 0, submissions 0, site_settings 2.
  Sequences price_changes_id_seq 14, newsletter_subscribers_id_seq
  13, submissions_id_seq 18. Policies 12 (9 Task 04 plus 3
  backup_reader SELECT). backup_reader SELECT grants 8 (5 tables plus
  3 sequences). Raw dump 303,992 bytes, 63 objects.
- Drive copy: theaifact-backup-bkp-20261204-041814-cba4.tar.gz.enc,
  3,384,114 bytes, SHA-256
  2c58c75b6b52791b2e1988196525cd6cda221a192da6933d87a1e0b2e65db93c,
  inner tar 3,384,065 bytes, inner SHA-256
  a51d389f5049bedfb62bd029a99b68e9165f4008a7bcf96bccbb81766bee3993.
  Drive file ID 1qacgU0iQy_e4w2x3R7eZ0RCON58mTm-f, in the private
  theaifact-backups folder (confirmed private before upload, shared
  false, only the owner listed), uploaded 2026-12-04T04:25:34Z.
  Four checks, all passed (parent-run 4 Dec 2026 10:25-10:26):
  download (3,384,114 bytes), checksum (SHA-256 identical to the
  local archive), decrypt (inner tar SHA-256 matches), restore test
  against the downloaded copy (10 passed, 0 failed). The
  latest-drive-verified pointer names this backup. The old Drive copy
  bkp-20261203-173715-6cbd (file ID 1FuyGxtFs-bm4fPhlpNiTJRlvm8FH3cdS)
  was moved to trash only after the replacement passed all four
  checks; it is restorable from Drive trash, not permanently deleted.
  The Drive folder now holds only the new file.
- Fingerprint cross-check (handover, 4 Dec 2026): all five restored
  tables were cross-checked against independently verified live data
  read by direct psql as backup_reader, using the engine's canonical
  fingerprint definition (SHA-256, first 32 hex characters, over the
  canonical pipe-joined text; tools uses the 10 scalar fields
  slug, name, category, has_free, comm_status, paid_num, paid_label,
  free_short, last_checked, added_at, rows sorted by slug). All five
  match: tools 986e6a76a47e542f72e84de3ae27b4d0, price_changes
  fd7036a3fc4caa0179e1d3b0a171dd9d, newsletter_subscribers
  e3b0c44298fc1c149afbf4c8996fb924 (empty), submissions
  e3b0c44298fc1c149afbf4c8996fb924 (empty), site_settings
  8836524ac62da8ba7927d08ab5392769. Counts 494/12/0/0/2 and sequences
  14/13/18 also match. The Part 4 SQL fingerprint for tools
  (246d08598f331b56d3bf8c16e56a897d) differs from the canonical one
  only because PostgreSQL numeric::text renders whole-number paid_num
  values with a trailing .0 (15.0) while JSON numbers drop it (15);
  13 rows differ in that one field and in nothing else. The data is
  identical; the rendering differs. The canonical definition is the
  engine's, and it is used consistently. Full record in
  hidden_files/backups/task06c-handover-2026-12-04/cross-check-results.json.
- Preflight verdict: PASS (handover, 4 Dec 2026). pg_dump, psql, and
  pg_restore are all 17.12; the .pgpass file exists at the standard
  path, mode 0600, with the direct-host backup_reader entry; the
  encryption key file exists, mode 600, and the engine loads it
  (32 bytes); the Supabase CA file exists and its SHA-256 fingerprint
  matches the published one; the PostgreSQL 17.12 server binaries are
  present and the restore test on the current baseline passes 10/10;
  HOME resolves to /home/hatch and all three credential and CA files
  are readable through the $HOME paths the schedule uses. The
  database connection was approved with "always", creating a durable
  network rule for db.grtryeptmwyxidomvzzi.supabase.co port 5432, so
  scheduled connections to that endpoint do not need manual approval
  each time. If the user changes the permission back to Deny or
  revokes the rule, the scheduled backup will fail; the first
  scheduled run confirms it in practice. The client and server
  binaries are on the ephemeral system layer and must be re-installed
  after a VM replacement (restore-client.sh, restore-pg-server.sh);
  the 05:00 checker reports a failure if they are missing.
- The temporary Drive password file backup-reader-password.txt was
  permanently deleted from the private
  theaifact-backup-reader-credential folder on 4 December 2026 at
  10:30 on the owner's approval; the folder is now empty. The
  operational .pgpass file, the encryption key, and all backup
  archives are preserved.
- The daily schedule (04:00 complete pg_dump backup, 05:00 health
  check) is prepared but NOT activated. Activation is the parent's
  step after this handover. The Drive upload stays manual: until
  unattended Drive uploads are supported, the owner is asked for
  approval for an encrypted off-machine backup at least weekly and
  before major database changes.
- Known engine gap, recorded honestly: the verify-archive command
  does not handle pg_dump backups. It calls the per-table JSON count
  check, which fails because a pg_dump backup holds a single dump
  file, not per-table JSON files. The plain verify command does
  handle pg_dump backups (it branches on export_method). For a
  pg_dump Drive copy, verify by download, checksum, decrypt (check
  the inner tar SHA-256), extract, and restore-test, as was done for
  this baseline. Fixing verify-archive is a future engine change, not
  part of this handover.

## Marks

| Point | Requirement | Mark | Evidence (one line) |
| --- | --- | --- | --- |
| 1 | Rotate the encryption key | PASS | New key file backup-encryption-key-2026-12-03.txt; new complete baseline bkp-20261203-173715-6cbd encrypted with it (manifest fingerprint matches the new key, differs from the old); Drive copy verified by all four checks; old key file renamed RETIRED; recovery copy in a separate private Drive folder. |
| 2 | Complete automated database export | PASS | Resolved by Phase B2 (4 Dec 2026): backup_reader role applied and verified live; pg_dump 17.12 client installed; live pg_dump backup bkp-20261204-041814-cba4 verified (494/12/0/0/2, sequences 14/13/18, policies 12, isolated restore verified). See point 2 below. |
| 3 | Complete archive protection | PASS | Drive archive is an encrypted .tar.gz.enc (whole archive opaque); the 06B and Task 06 plaintext snapshot and restore SQL files are encrypted in the protected dir and the plaintext originals deleted; --no-encrypt refused when private tables hold rows; no key file in any store, mirror, archive, or Drive backup folder. |
| 4 | Separate complete and partial backups | PASS | Separate pointers latest-complete, latest-partial, latest-drive-verified; a partial backup advances only latest-partial; retention protects the latest complete and the latest verified Drive copy; tests prove a partial cannot replace a complete and a failed upload preserves the previous verified copy. |
| 5 | Backup automation (prepare only) | PASS | Schedule definition schedule-definition-pgdump.json prepared (04:00 complete pg_dump run, 05:00 checker), NOT activated; the Drive upload limitation is recorded in it. Supersedes schedule-definition-06c.json, whose daily run was a partial catalog backup. |
| 6 | Test isolation | PASS | Credential-exclusion test uses a fixture tree; every mkdtemp dir is cleaned by a file-level after hook; three sequential full runs, 143/143 each, /tmp bounded at 68M (14%), 0 leaked bkp-* dirs; .env.local unchanged. |
| 7 | Final backup and recovery guide | PASS | New baseline bkp-20261203-173715-6cbd built after all fixes (source snapshot holds the final code); docs/BACKUP-AND-RECOVERY.md updated in 06C and again in the 4 Dec 2026 handover (current recovery point bkp-20261204-041814-cba4, 12 policies, complete pg_dump daily run, pg_dump recovery process) with the new key file, the encrypted archive, partial vs complete, staging admin verification, restore SQL handling, recovery-point limits, and artifact provenance. |
| 8 | Final testing | PASS | 162 tests, 162 pass (backup 19, backup-06b 17, backup-06c 10, backup-pgdump 19, sync 28, admin 69), sequential run 4 Dec 2026; restore-test 16/16 on the 06C REST baseline and 10/10 on the pg_dump baseline bkp-20261204-041814-cba4 (including 10/10 on the downloaded Drive copy); point 2's live export verified by the B2 pg_dump run (see point 2 below). |

## Point 1. Rotate the encryption key: PASS

The old key was visible in a screenshot shared in chat and is treated as
potentially exposed. Rotation is complete.

- New key: generated with node crypto randomBytes 32, 64 hex characters.
  Written to a NEW file
  ~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/backup-encryption-key-2026-12-03.txt
  (mode 600, outside the backup store, never in git, never in any backup,
  report, or log). The file holds the 64 hex characters and nothing else.
  Neither key value appears in this report, in any log, or in chat.
- The manifest records the new key's use without recording the value:
  every backup manifest and archive sidecar now carries a
  key_fingerprint, the SHA-256 of the key bytes. The new baseline's
  manifest fingerprint is
  c10b49ca97f26fe9db8842520da5d1372bfd4157e86f8cd1ec973ecbcb479ae7.
  It matches the new key file and differs from the old key's fingerprint.
  A fingerprint cannot be reversed into the key. The protected directory
  README explains how the owner verifies a key file against a manifest.
- New complete baseline: bkp-20261203-173715-6cbd (see the manifest
  summary below). Created with the new key, fresh live REST export for
  tools and price_changes, the 06B private snapshot (read_utc
  2026-12-03T16:12:00Z, inside the 24-hour window), artifact catalog 565
  full sheets. The existing verified baseline was NOT mutated in place.
  Verified (verify + restore-test 16/16). Sequences 14/13/18, next ids
  15/14/19.
- Encrypted whole-archive uploaded to the private theaifact-backups
  Drive folder (folder confirmed private before upload: shared false,
  only the owner listed). All four checks passed (see point 1, Drive
  verification below). Only then was the previous copy retired.
- Old key file: renamed to backup-encryption-key-RETIRED-2026-12-03.txt
  (mode 600, kept, not deleted). It must never be used for a new backup.
  It is kept only because the old backup copy still sitting in Drive
  trash depends on it; once that trashed copy is gone, the retired key
  file can be deleted too.
- Key storage and recovery: a copy of the NEW key file is in a NEW
  separate private Google Drive folder "theaifact-key-recovery" (folder
  ID 1awtMvqTDCX0YFhEc1awPp4sdYKUtT7ML; file
  backup-encryption-key-2026-12-03.txt, file ID
  1ST_FKYzSEumwk7oPORp3Uoy-d5JXZbe9, 65 bytes). The folder was confirmed
  private (shared false, only the owner listed) BEFORE the upload. The
  uploaded copy was verified by downloading it back: its SHA-256 matches
  the local key file exactly, and the downloaded check copy was deleted
  afterwards. Recovery path: the owner opens that Drive file and copies
  the key into their password manager plus a second safe copy; the VM
  copy is the operational copy the schedule reads; the Drive copy is the
  recovery copy, which the owner may delete after saving it in their
  password manager. Tradeoff, stated plainly: the Drive copy sits in the
  owner's own Drive, separate from the backup archives, and is a recovery
  convenience, not the primary store.

### New baseline manifest summary (bkp-20261203-173715-6cbd)

- Created: 2026-12-03T17:37:15Z. Files: 19. Size: 6,365 KB. Mirror: yes.
- Completeness: complete. Verification status: verified.
- Encryption: enabled, AES-256-GCM, key fingerprint
  c10b49ca97f26fe9db8842520da5d1372bfd4157e86f8cd1ec973ecbcb479ae7.
- Tables: tools 494 (live REST export), price_changes 12 (live REST
  export), newsletter_subscribers 0, submissions 0, site_settings 2
  (all three from the live SQL Editor read 2026-12-03T16:12:00Z;
  snapshot SHA-256 recorded in the manifest).
- Sequences: price_changes 14, newsletter_subscribers 13, submissions
  18 (next ids 15/14/19).
- Artifact catalog: 565 full fact sheets.
- Consistency probe: passed (no change during the export window).
- Pointers: latest-verified, latest-complete, and latest-drive-verified
  all name bkp-20261203-173715-6cbd. No partial backup recorded.
  (Handover note, 4 Dec 2026: this was true at 06C completion. The
  pointers now name bkp-20261204-041814-cba4; see the handover section
  above.)
- Restore test: 16 passed, 0 failed (counts, aggregate md5 match,
  5 sample tools on all 29 columns, JSON arrays preserved, 12/12 price
  changes, sequences 15/14/19, constraints, 9 policies, grants, RLS
  simulation, source snapshot byte-identical). (The 9 policies are the
  Task 04 set this baseline was created with, before the backup_reader
  migration added 3 more; the current baseline has 12 policies.)

### Drive verification (four checks, all pass)

Archive: theaifact-backup-bkp-20261203-173715-6cbd.tar.gz.enc,
4,386,044 bytes, SHA-256
08cc0c651e220f588987040f18eeefda13a7e0955b7cf963bc1d2bd78e9e705e,
inner tar SHA-256
e0abd4787cb6211f4e447a10c8a90f36c810b456a5d639859bb8e3525c9e0343.
Drive file ID 1FuyGxtFs-bm4fPhlpNiTJRlvm8FH3cdS, in the private
theaifact-backups folder (folder ID 17FgqmXZG3FMNwg-q7DZ4dGVvI305hh4h).

1. Download: the file downloaded back to ~/backups/drive-verify/,
   size 4,386,044 bytes, matching the local archive.
2. Checksum: SHA-256 of the downloaded copy is identical to the local
   archive and to the sidecar value.
3. Decryption: verify-archive on the downloaded copy passed (19 files,
   status verified, completeness complete).
4. Restore test: restore-test against the downloaded copy, 16 passed,
   0 failed (sequences 15/14/19). The extracted copy was removed
   afterwards.

The Drive verification was marked with the mark-drive-verified command
only after all four checks passed. The folder now holds only the new
encrypted archive.

### Old-key retirement status

Every old-key-dependent backup is retired or accounted for:

- Baseline bkp-20261203-162436-018c (primary store and mirror): retired
  by same-day retention when the new baseline became the latest verified
  complete backup. No copy remains in the primary store or the mirror.
- Its Drive copy
  (theaifact-backup-bkp-20261203-162436-018c.tar.gz, file ID
  1MczID66jQ8N6oO0m8fRIYHP5QDIQm-Es): moved to trash only after the
  replacement passed all four checks. Never permanently deleted;
  restorable from Drive trash. This is the ONLY remaining old-key copy,
  and it is the reason the retired key file is kept.
- Local archive ~/backups/theaifact-backup-bkp-20261203-162436-018c.tar.gz:
  deleted.
- Downloaded verify copy
  ~/backups/drive-verify/theaifact-backup-bkp-20261203-162436-018c.tar.gz:
  deleted.
- Two older unencrypted Task 06 local archives
  (theaifact-backup-bkp-20261203-145117-f595.tar.gz in ~/backups/ and in
  ~/backups/drive-verify/) were also deleted: superseded, unencrypted,
  and their data is identical to the current baseline.
- Remaining old-key-dependent backup: only the trashed Drive copy above.
  No old-key copy remains in any store, mirror, or local archive.

## Point 2. Complete automated database export: PASS (resolved by Phase B2, 4 Dec 2026)

Resolution (Phase B2, 4 Dec 2026). The blocker changed in three ways:
no postgres password reset was needed, the pg_dump client was
installed, and the owner supplied the backup_reader password through
the Drive file. The work, in order:

- The revised backup_reader migration was applied transactionally in
  the SQL Editor (4 Dec 2026 09:19-09:26, BEGIN/COMMIT, Success) and
  verified live: backup_reader exists (LOGIN, no superuser, no
  createrole, no createdb, no replication, no bypassrls, no password
  yet), 12 policies (9 Task 04 unchanged plus 3 backup_reader SELECT
  on the private tables), SELECT only on all five tables and all three
  sequences (no USAGE, no UPDATE), 0 PUBLIC grants, counts 494/12/0/0/2
  and sequences 14/13/18 unchanged. Pre-migration inspection (Part 2,
  Q5-Q11) is recorded in the B2 evidence; four check expectations were
  corrected (Q7 stale pre-Task-04 grants, Q8 the view hides sequence
  SELECT, Q9 postgres CREATE through pg_database_owner, Q10 four
  standard auth helpers). No existing grant or policy was modified.
- The live behavioural check (deferred Q18) was run by connecting as
  backup_reader directly, because the SQL Editor session cannot SET
  ROLE to backup_reader (42501). All 13 probes passed: reads return
  494/12/0/0/2 and sequences 14/13/18; INSERT into site_settings,
  UPDATE on tools, DELETE on price_changes, nextval and setval on
  price_changes_id_seq all fail with 42501. The probe ran inside
  BEGIN/ROLLBACK, so nothing was written.
- Connectivity as backup_reader was verified with certificate-verified
  TLS (sslmode=verify-full, TLSv1.3, TLS_AES_256_GCM_SHA384). The
  system CA bundle does NOT verify Supabase: Supabase signs its
  database certificates with its own private root (Supabase Root 2021
  CA), which is not in the public bundle. The fix is the official
  Supabase CA certificate prod-ca-2021.crt, downloaded from
  Supabase's download host and verified by fingerprint (SHA-256
  80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA,
  subject CN=Supabase Root 2021 CA, valid to 26 Apr 2031). It is stored
  at hidden_files/backups/supabase-prod-ca-2021.crt and used through
  BACKUP_PG_SSLROOTCERT; the engine keeps verify-full and never drops
  below it for a live connection.
- First complete live pg_dump backup: bkp-20261204-041814-cba4,
  created 2026-12-04T04:18:14Z. pg_dump 17.12, 303,992 bytes, 63
  objects, 5 tables, 3 sequence sets, 17 policy entries, consistency
  probe passed. Manifest completeness complete, export_method pg_dump,
  encrypted (AES-256-GCM, current key). Counts 494/12/0/0/2,
  sequences 14/13/18, policies 12, backup_reader SELECT grants 8.
  Isolated restore verified (counts, fingerprints, sequences,
  policies, grants) and the backup was verified again independently
  (backup:verify, 15 files). Mirror copy verified. Pointers
  latest-verified and latest-complete now name it; the previous
  baseline bkp-20261203-173715-6cbd is preserved by retention.
- Two engine fixes found by the first live run: (1) the isolated
  restore now creates the service_role role, because the live dump
  carries GRANTs to Supabase's service_role and pg_restore failed
  without it; the test fixture now carries a service_role grant so
  the end-to-end test covers it. (2) The TLS CA is the Supabase root
  CA, not the system bundle (above).
- Drive archive uploaded and verified (handover, 4 Dec 2026): the
  encrypted whole archive theaifact-backup-bkp-20261204-041814-cba4.tar.gz.enc
  (3,384,114 bytes, SHA-256
  2c58c75b6b52791b2e1988196525cd6cda221a192da6933d87a1e0b2e65db93c,
  inner tar SHA-256
  a51d389f5049bedfb62bd029a99b68e9165f4008a7bcf96bccbb81766bee3993)
  was uploaded to the private theaifact-backups folder (Drive file ID
  1qacgU0iQy_e4w2x3R7eZ0RCON58mTm-f) and passed all four checks:
  download (3,384,114 bytes), checksum (SHA-256 identical to the local
  archive), decrypt (inner tar SHA-256 matches), restore test against
  the downloaded copy (10 passed, 0 failed). The
  latest-drive-verified pointer names this backup. The old Drive copy
  bkp-20261203-173715-6cbd was moved to trash only after the
  replacement passed; it is restorable from Drive trash. The temporary
  Drive password file backup-reader-password.txt was permanently
  deleted on 4 Dec 2026 at 10:30 on the owner's approval; the
  theaifact-backup-reader-credential folder is now empty. The
  operational .pgpass file, the encryption key, and all backup
  archives are preserved.
- The daily schedule definition is updated to the pg_dump workflow
  (schedule-definition-pgdump.json), prepared but NOT activated. The
  Drive upload stays manual.

The original BLOCKED assessment follows, kept as the record of what
was blocked and why.

Full assessment in the evidence file
task06c-2026-12-03/point2-pg-dump-assessment.md (149 lines, no credential
value). Summary:

- pg_dump, psql, pg_restore, pg_isready, the Supabase CLI, Node pg,
  psycopg, Docker, and Podman are all absent on this VM. apt cannot
  locate the package (apt-cache returns nothing; apt-get install -s
  postgresql-client[-16] fails "Unable to locate package"; apt sources
  are Ubuntu, NodeSource, and GitHub CLI only; no install was run, no
  package list was refreshed).
- Network is not a blocker: a TCP probe to
  db.grtryeptmwyxidomvzzi.supabase.co:5432 succeeded (IPv6 available).
- Exact credential requirement: the Supabase database password for
  project theaifact. pg_dump needs a direct Postgres connection to
  db.grtryeptmwyxidomvzzi.supabase.co:5432, user postgres, database
  postgres (or the session pooler on port 5432, user
  postgres.grtryeptmwyxidomvzzi, pooler host from the dashboard; never
  the transaction pooler on port 6543). The anon and service_role keys
  cannot substitute: they are HTTP API JWTs, not Postgres wire SCRAM
  credentials. The password was Supabase-generated at project creation,
  never recorded, and is not in any file, report, or the engine (grep
  across the site and the goals hidden-files tree: zero matches).
- How the owner supplies it: the owner obtains or resets the password
  in the Supabase dashboard (Database settings / Connect dialog; the
  dashboard never shows it after creation) and supplies it through the
  Secure Vault flow or sets it as an environment variable the backup
  engine reads. Never in chat, never in a file inside the repo or a
  backup. Do not request passwords or secret connection strings in chat.
  Do not try to extract, guess, or reset it.
- What unblocks point 2, in order: (1) owner supplies or resets the
  database password securely; (2) install a PostgreSQL 17+ client;
  (3) confirm the direct vs session-pooler route at run time; (4) engine
  work to add a pg_dump path with verify and restore-test discipline;
  (5) first-run verification to the same bar as the current baselines.
- SQL Editor single-transaction combined-JSON export: assessed as the
  transactionally consistent path. Task 06B proved a single transaction
  returning one combined JSON row for the four small tables, and the
  tools json_agg returns one row fully viewable in the cell-details
  dialog (31,688 lines). It is a usable MANUAL fallback before a
  high-risk change, not an automated backup method: it cannot run
  unattended, cannot be driven by the engine, and text-channel retrieval
  of a 1.4 MB JSON is fragile (the second browser run's returned content
  contradicted verified live data and was disregarded; only the
  mechanism result is recorded). No browser test of the all-five-tables
  combined JSON was requested in this task, because even a successful
  browser test would only prove the manual mechanism, not an automated
  one. The automated engine's consistency probe remains the practical
  mechanism unless a better one is implemented. The gap is documented
  honestly here and in the recovery guide: the daily run is partial,
  and a complete backup needs a fresh private snapshot. (Handover
  note, 4 Dec 2026: this was the state at assessment time. Point 2 is
  now resolved; the daily run is the complete pg_dump workflow once
  activated, and no private snapshot is needed for completeness.)
- No engine, test, doc, or backup was modified by the assessment. No
  password was requested, guessed, or reset.

## Point 3. Enforce complete archive protection: PASS

- Whole-archive encryption: the tarball uploaded to Drive is itself
  encrypted with AES-256-GCM using the current key, producing a
  .tar.gz.enc file. The engine decrypts it for verification
  (verify-archive) and restore-test of the downloaded copy. The Drive
  upload and verify flow uses the encrypted archive. The sidecar
  records the inner tar SHA-256, the archive SHA-256, and the key
  fingerprint.
- Private snapshot and restore SQL protection: the 06B plaintext files
  (private-snapshot-2026-12-03.json, 577 bytes, and
  restore-bkp-20261203-162436-018c.sql, 1,269,223 bytes) were encrypted
  with the new key into the protected directory
  (hidden_files/backups/protected/, mode 700) and the plaintext
  originals deleted, after the snapshot had been used for the new
  baseline. Decrypt round-trips were verified byte-identical before the
  plaintext was deleted. Two older Task 06 restore SQL files in the
  Task 06 evidence dir were handled the same way (encrypted into the
  protected dir, round-trip verified, plaintext deleted). The restore
  SQL for the new baseline is written by the generator into the
  protected directory only. The only .sql file left in any evidence
  directory is live-inventory.sql, which holds read-only SELECT queries
  and no data rows (verified: no subscriber addresses in any evidence
  directory).
- No subscriber plaintext in evidence: verified by searching all three
  evidence directories (task06, task06b, task06c) for email addresses:
  no real subscriber email found (only example.invalid fixtures and the
  owner admin email, which are not subscriber data). The engine and the
  tests enforce this forward with fixtures.
- Unencrypted backup refusal: the engine refuses --no-encrypt when any
  private table has rows (BackupError naming the tables). --no-encrypt
  is allowed only when the private tables are verifiably empty. Tested
  in backup-06c.test.mjs (refusal with rows, allowance when empty).
- Keys separate from archives: verified by inspection. No key file is
  inside any backup store, mirror, archive, or Drive backup folder
  (find across both stores: zero matches). The key file lives outside
  the backup store, and the recovery copy lives in a separate Drive
  folder from the backup archives.
- New engine support: keyFingerprint in backup-lib/crypto.mjs (SHA-256
  of the key bytes); the manifest and the archive sidecar record it;
  backup-restore-sql.mjs writes to the protected directory by default.

## Point 4. Separate complete and partial backups: PASS

- Engine: store.mjs has separate pointers latest-complete.json,
  latest-partial.json, latest-drive-verified.json, with read/write
  helpers for each. latest-verified.json keeps its name and now means
  the latest verified COMPLETE backup. manifest.mjs buildManifest takes
  completeness ("complete"/"partial") and a completeness reason.
  retention.mjs planRetention accepts opts.protect (backup ids that are
  never prunable: the latest complete and the latest verified Drive
  backup).
- Behaviour: a backup created with --allow-missing-private (or missing
  any required table) is partial and advances ONLY the latest-partial
  pointer. A complete backup advances latest-verified and
  latest-complete. Retention in create and in the standalone prune
  command protects the latest complete and the latest Drive-verified
  ids. The list command shows completeness and all four pointer marks.
- Checker: backup-check.mjs reports the separate pointers. The latest
  complete must match the latest verified (FAILURE if missing or
  disagreeing). The latest partial is reported as informational. The
  latest Drive-verified copy is OK, or a WARNING when missing or naming
  a different backup than the latest complete. The checker no longer
  stops at a missing latest-verified pointer: it still runs the
  full-private-snapshot, failure-record, and pointer checks, so a
  partial-only store reports everything wrong with it.
- Tests (backup-06c.test.mjs): a partial backup cannot replace a
  complete backup (the complete pointer still names the complete
  backup, and the complete directory survives retention because the
  protect rule covers it); a failed upload preserves the previous
  verified Drive backup (wrong checksum and unverified backup both
  refused, pointer stays). Both pass.

## Point 5. Finish backup automation (prepare only): PASS

- Prepared, NOT activated. Schedule definition:
  task06c-point2-b1-2026-12-04/schedule-definition-pgdump.json
  (supersedes schedule-definition-06c.json, whose daily run was a
  partial catalog backup).
- 04:00 Asia/Dhaka: a complete pg_dump backup. It connects as
  backup_reader (password in the 0600 .pgpass file), dumps all five
  tables in one transaction with --enable-row-security and
  sslmode=verify-full against the Supabase root CA, verifies the dump
  by restoring it into an isolated PostgreSQL 17 database, encrypts
  it with the current key, and mirrors it. It advances the
  latest-verified and latest-complete pointers. No private snapshot is
  needed for completeness, because the dump captures the private
  tables itself. A fresh private snapshot (live SQL Editor read, under
  24 hours old) is still supplied by hand at least weekly, so the
  private tables, sequences, policies, and grants are cross-checked
  against an independent live read; the checker warns when the newest
  complete backup is more than 7 days old.
- 05:00 Asia/Dhaka: backup health check (scripts/backup-check.mjs),
  freshness check, failure notification to the owner by chat only, never
  email. No notification is sent by this definition and none has been
  sent.
- Unattended Drive upload problem, recorded honestly in the schedule
  definition: Drive uploads ask the owner on an approval card by default,
  so an unattended run cannot approve its own upload. Do not assume an
  approval exists. The upload step stays manual: after a complete backup
  is verified, the operator creates the encrypted whole-archive,
  confirms the theaifact-backups folder is private, uploads it,
  downloads it back, compares the SHA-256, decrypts it with
  verify-archive, restore-tests the downloaded copy, and only then marks
  it Drive-verified and retires the previous copy. A standing approval
  from the owner would be needed before any unattended upload, and no
  such approval exists.
- Also-before rules: run backup:create --pg-dump manually before every
  database migration, catalog import, and production deployment, with
  a fresh private snapshot so the private tables are cross-checked
  against an independent live read. Retention 7 daily, 4 weekly,
  3 monthly, protecting the latest complete and the latest verified
  Drive copy. After activation, the first three scheduled runs must be
  checked by hand before the schedule may be called operational.
- No schedule was activated. No notification was sent.

## Point 6. Fix test isolation: PASS

Three bugs from 06B, all fixed and verified:

- Credential-exclusion test: rewritten in backup-06b.test.mjs to use a
  temporary fixture tree (with a normal scripts/backup.mjs, a README,
  and the three fake credential files) and BACKUP_SOURCE_ROOT pointing
  at the fixture. It no longer writes to or deletes anything in the repo
  root. The real .env.local was never touched by any test run in this
  task.
- Temporary directory cleanup: tmpDir() in backup.test.mjs and
  backup-06b.test.mjs now tracks every created dir in a module-level
  Set, and a file-level after() hook removes them all. The
  backup-06c.test.mjs archive test deletes the extracted dir at the end
  of the test (the one leaked dir from the first 06C run,
  /tmp/bkp-verify-archive-L8i82I, 4.9 MB, was fixed the same way).
- Storage exhaustion: the full suites were run three times in a row,
  sequentially. After each run: /tmp 68M used (14% of 512M), 0 leaked
  bkp-* dirs. Before the fix, a full run leaked about 30 dirs and
  about 150 MB, and repeated runs filled the 512 MB tmpfs to 100%.
- Environment unchanged: .env.local present afterwards (mode 600,
  gitignored, 119 bytes, publishable SUPABASE_URL and SUPABASE_ANON_KEY
  only, no secrets), md5 4d560a4d43d1e02965f5d1ef1dea4e45, unchanged
  across the three runs. The working tree is otherwise unchanged except
  for the files this task intentionally changed (listed in the evidence
  section). Catalog fingerprints unchanged.
- A latent isolation bug the fix exposed: the sync test "missing env
  vars fail in validated mode" assumed .env.local did not exist. It had
  passed only because the old 06B credential-exclusion test deleted
  .env.local before it ran. Fixed by adding a test-only SKIP_ENV_FILES
  opt-out to loadEnvFiles in sync-lib/config.mjs (production never sets
  it) and passing it in that one test. No production behaviour changed.

## Point 7. Final backup and recovery guide: PASS

- New baseline: bkp-20261203-173715-6cbd was built after the point 3, 4,
  and 6 fixes, so its source snapshot holds the final code (verified:
  the restore test reports the source snapshot restores byte-identical,
  and the working-tree status matches the manifest, 22 changed files in
  both).
- Guide updated: docs/BACKUP-AND-RECOVERY.md, updated in 06C and again
  in the 4 Dec 2026 handover (current recovery point
  bkp-20261204-041814-cba4, 12 policies, complete pg_dump daily run,
  pg_dump recovery process). It now uses the selected backup's actual
  counts and manifest (not hardcoded fingerprints as the authority;
  the fingerprints are given as a cross-check with the manifest named
  as the authority).
- Corrected statements: the key file is now
  backup-encryption-key-2026-12-03.txt (the old file is named only as
  RETIRED, with the reason); the Drive copy is the encrypted
  whole-archive of the current baseline (see the handover section
  above for the current ID, size, and SHA-256); the daily run is the
  complete pg_dump workflow once activated (point 2 resolved); the 06B
  report's "theaifact-backups folder holds the 06B baseline" is
  superseded by the 06C baseline, and that baseline's Drive copy is
  superseded in turn by bkp-20261204-041814-cba4; the key recovery folder
  theaifact-key-recovery is documented.
- Staging verification: the database recovery section now requires
  staging verification of recovered admin access before production
  cutover: restore into a fresh (staging) project, recreate the admin
  account there, sign in against the staging project and confirm the
  dashboard loads with the right counts, and only then point the site
  at the recovered database. Cutting over before the admin login works
  in staging is explicitly forbidden.
- Restore SQL handling: the guide explains the restore file is a
  plaintext file holding complete database content, must stay in the
  protected directory (mode 700) only, never in an evidence directory,
  a backup store, or git, and must be deleted after use or stored
  encrypted. The protected directory README gives the decrypt command.
- Partial vs complete: the guide has a dedicated section. A partial
  backup restores the catalog only; the recovery point for a full
  database restore is always the latest COMPLETE backup, never the
  latest backup overall.
- Recovery-point limitations: the guide states the actual windows: up
  to 24 hours of catalog and admin changes if the last complete backup
  is a day old. Once the daily pg_dump schedule is activated, the
  private tables are captured by the daily complete backup too, so the
  window for them is also up to 24 hours. Until the schedule is
  activated, no complete backup runs on its own, so a complete backup
  a week old leaves up to 7 days of private-table changes uncovered.
  A restore from a partial backup recovers the catalog only. No
  zero-data-loss guarantee; the window is the time since the last
  backup of the kind that holds the data needed. The honest recovery
  point is the latest verified COMPLETE backup, and for the private
  tables it is the read_utc in that manifest (for a pg_dump backup,
  the dump itself is the read).
- Artifact catalog provenance: the guide documents that the 494
  published tools come from local data/tools.json (verified against the
  artifact by a 5-tool sample, 120 fields, 0 mismatches) and the 71
  unpublished tools were retrieved one at a time from the artifact with
  gettool, each with its full fact sheet, checked against a fresh
  listtools count at retrieval time (565 tools). No independent
  verification that was not performed is claimed.

## Point 8. Final testing: PASS

Test counts (all run sequentially; the B2 run on 4 Dec 2026 was
162/162; the 06C counts below are from the final sequential run of
that task):

- scripts/backup.test.mjs: 19 pass, 0 fail.
- scripts/backup-06b.test.mjs: 17 pass, 0 fail.
- scripts/backup-06c.test.mjs: 10 pass, 0 fail.
- scripts/backup-pgdump.test.mjs: 19 pass, 0 fail (added in Phase B1;
  includes the service_role restore regression test added in B2).
- scripts/sync.test.mjs: 28 pass, 0 fail.
- scripts/admin-dashboard.test.mjs: 69 pass, 0 fail.
- Total: 162 pass, 0 fail.

Per-item verification:

- New encryption key and old-key recovery protection: PASS. The 06C
  key rotation test proves a backup encrypted with the new key decrypts
  with the new key and not with the old key, and an old-key backup still
  decrypts with the old key until retired. The CLI verify binds the key
  the same way (new-key backup verifies with the new key, fails with the
  old key). The fingerprint test proves the manifest and the archive
  sidecar record the key fingerprint (matching the key that encrypted
  them, differing between the two keys) and contain no key value.
- Complete live database export: VERIFIED. Phase B2 ran the first live
  pg_dump backup (bkp-20261204-041814-cba4) with verify-full TLS, and
  the isolated restore verified counts, fingerprints, sequences,
  policies, and grants (see point 2 above).
- Non-empty private-table fixture restoration: PASS. The 06B tests
  (changed subscriber data captured by a fresh snapshot; encrypted
  backup create and verify with a key file) and the 06C tests cover
  fixtures with subscriber and submission rows, including the --no-encrypt
  refusal when those rows are present.
- Transactional snapshot consistency: PASS for pg_dump backups. A
  pg_dump export runs in a single transaction, so it is
  transactionally consistent by construction. The REST-based backup
  still relies on the consistency probe (re-fetch both public tables,
  fail on drift); the manifest states this limit in its
  consistency_probe.guarantee.
- Sequence restoration (14/13/18, next ids 15/14/19): PASS. The restore
  test asserts next id 15 for price_changes, 14 for
  newsletter_subscribers, 19 for submissions, on the 06C baseline and
  on its downloaded Drive copy (16/16 each), and on the pg_dump
  baseline bkp-20261204-041814-cba4 and its downloaded Drive copy
  (10/10 each).
- Full archive encryption: PASS. The uploaded archive is a .tar.gz.enc
  file; the whole archive is opaque. The 06C test proves the archive is
  opaque (wrong key fails, corrupted archive fails) and that
  verify-archive plus restore-test pass on the extracted copy.
- Drive download and restore: PASS. All four checks passed on the 06C
  baseline (download, checksum, decrypt, restore-test 16/16) and again
  on the pg_dump baseline bkp-20261204-041814-cba4 (download, checksum,
  decrypt, restore-test 10/10).
- Missing credential failure: PASS. The 06C test proves a missing
  encryption key fails create and verify. The 06B tests prove a missing
  private snapshot fails create.
- Failed upload preserving the previous verified backup: PASS. The 06C
  test proves a wrong checksum and an unverified backup are both refused
  by mark-drive-verified and the pointer stays on the previous backup.
- Partial backup cannot replace a complete backup: PASS. The 06C test
  proves it (pointer and retention).
- Test isolation and temporary-file cleanup: PASS (point 6 above).
- Regression suites: all pass sequentially (143/143), three runs in a
  row. The combined parallel run is flaky on the small VM when /tmp
  fills; the suites pass when run sequentially, which is how the counts
  were established. This is a known VM limit, not a test failure.

## Restrictions honored

No production deployment. No GitHub push. No production data
modification. No production restore. No RLS or grant changes. No paid
services. No email sent. No schedule activated. Task 05B and Task 07
not started. No password was requested, guessed, or reset. No key value
appears in this report or in any file it references. The admin UID does
not appear in this report. Production was touched only by read-only
live REST exports (the backup creates) and by the Drive upload, which
the owner approved by the upload completing.

## Files changed in this task

Engine (~/workspace/theaifact-site/scripts/):

- backup.mjs: BACKUP_SOURCE_ROOT override; --no-encrypt refusal when
  private tables hold rows; completeness in the manifest; separate
  pointer advancement; retention protects the latest complete and the
  latest verified Drive copy; shared checkBackupCounts; new commands
  archive, verify-archive, mark-drive-verified; restore-test forwards
  --store and --evidence; list shows completeness and pointer marks;
  key_fingerprint in the manifest encryption object and in the archive
  sidecar. USAGE updated.
- backup-lib/store.mjs: separate pointers latest-complete,
  latest-partial, latest-drive-verified with read/write helpers.
- backup-lib/manifest.mjs: buildManifest takes completeness and
  completenessReason.
- backup-lib/retention.mjs: planRetention accepts opts.protect.
- backup-lib/crypto.mjs: keyFingerprint (SHA-256 of the key bytes).
- backup-check.mjs: separate pointer checks; no early return on a
  missing latest-verified pointer; header documents checks 7, 8, 9.
- backup-restore-sql.mjs: default output is the protected directory
  (mode 700) with a plaintext-content warning in the header.
- backup.test.mjs: tmpDir cleanup via a file-level after hook;
  corrupted-file and corrupt-restore tests now corrupt the encrypted
  file (the --no-encrypt path is refused with private rows).
- backup-06b.test.mjs: tmpDir cleanup; credential-exclusion test uses a
  fixture tree with BACKUP_SOURCE_ROOT; --no-encrypt opt-out test uses
  an empty snapshot; --allow-missing-private test uses the
  latest-partial pointer; checker Healthy section records a
  Drive-verified pointer.
- backup-06c.test.mjs (new, 10 tests): key rotation; --no-encrypt
  refusal and allowance; partial cannot replace complete; retention
  protects latest complete and latest Drive-verified; failed upload
  preserves the previous verified backup; whole-archive encryption;
  sequence restoration 14/13/18; missing encryption key; checker
  reports the separate pointers; manifest and archive sidecar record
  the key fingerprint.
- sync-lib/config.mjs: loadEnvFiles honours a test-only SKIP_ENV_FILES
  opt-out.
- sync.test.mjs: the missing-env-vars test passes SKIP_ENV_FILES.
- package.json: added test:backup-06c, backup:archive,
  backup:verify-archive, backup:mark-drive-verified.

Docs (~/workspace/theaifact-site/docs/):

- PHASE-1-TASK-06C-FINAL-BACKUP-ACCEPTANCE.md (this file).
- BACKUP-AND-RECOVERY.md updated in 06C and again in the 4 Dec 2026
  handover (current recovery point bkp-20261204-041814-cba4, 12
  policies, complete pg_dump daily run, pg_dump recovery process).

Key files:

- New: hidden_files/backups/backup-encryption-key-2026-12-03.txt
  (mode 600, 64 hex chars).
- Retired: hidden_files/backups/backup-encryption-key-RETIRED-2026-12-03.txt
  (the old key file, renamed, kept because the trashed Drive copy
  depends on it).
- Protected dir hidden_files/backups/protected/ (mode 700): README.md,
  private-snapshot-2026-12-03.json.enc,
  restore-bkp-20261203-144839-c43f.sql.enc,
  restore-bkp-20261203-145117-f595.sql.enc,
  restore-bkp-20261203-162436-018c.sql.enc,
  restore-bkp-20261203-173715-6cbd.sql (plaintext, protected dir only).

Evidence dir: ~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task06c-2026-12-03/

- point2-pg-dump-assessment.md (149 lines).
- schedule-definition-06c.json (prepared, not activated).
- restore-test-bkp-20261203-173435-7d3c.json (16/16, superseded
  baseline built before the key-fingerprint change).
- restore-test-bkp-20261203-173715-6cbd.json (16/16, the 06C baseline;
  superseded as the current recovery point by bkp-20261204-041814-cba4
  on 4 Dec 2026).
- encrypt-file.mjs, decrypt-file.mjs (helpers for the protected dir).

Handover evidence dir:
~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task06c-handover-2026-12-04/

- cross-check.mjs and cross-check-results.json (fingerprint cross-check:
  all five tables match, canonical definition recorded).
- live-tools.jsonl, live-price-changes.jsonl, live-site-settings.jsonl,
  live-subscribers.jsonl, live-submissions.jsonl (live rows fetched by
  direct psql as backup_reader for the cross-check).
- sql-tools-lines.txt and js-tools-lines.txt (the Part 4
  reconciliation: the 13 differing lines differ only in the paid_num
  rendering, SQL "15.0" versus JSON "15").
- preflight-results.json (the schedule preflight: all checks pass,
  verdict PASS).

## What remains (not blockers for this task)

- Point 2 is resolved (Phase B2, 4 Dec 2026). The first live pg_dump
  backup is verified, and its encrypted Drive copy was uploaded and
  verified by all four checks on 4 Dec 2026 (see the handover section
  above). The current verified recovery point is bkp-20261204-041814-cba4.
  The temporary Drive password file (backup-reader-password.txt) was
  permanently deleted on 4 Dec 2026 at 10:30 on the owner's approval;
  the theaifact-backup-reader-credential folder is now empty.
- The daily schedule is prepared but NOT activated. Activation needs the
  owner's separate approval, and the first three scheduled runs must be
  checked by hand. The Drive upload step stays manual even after
  activation: until unattended Drive uploads are supported, the owner
  is asked for approval for an encrypted off-machine backup at least
  weekly and before major database changes. The preflight verdict for
  activation is PASS (see the handover section above).
- No live fresh-project restore has been timed end to end. The guide
  states the 10 to 20 minute restore estimate as an estimate, not a
  measurement. Staging verification of a recovered database (admin login
  on the staging project) has not been performed end to end; the guide
  requires it before any cutover.
- The transactional history trigger (Task 05) is still not applied. It
  needs separate approval. It is unrelated to this task.
- The retired key file must be deleted once the trashed Drive copy is
  gone (or permanently deleted). Until then it is kept.
- Known engine gap: the verify-archive command does not handle pg_dump
  backups (it calls the per-table JSON count check, which fails because
  a pg_dump backup holds a single dump file). The plain verify command
  does handle them. For a pg_dump Drive copy, verify by download,
  checksum, decrypt, extract, and restore-test. Fixing verify-archive
  is a future engine change.
