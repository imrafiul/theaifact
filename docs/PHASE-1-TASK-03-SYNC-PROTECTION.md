# Phase 1, Task 03: Prebuild Sync Protection

Date: 3 December 2026. Local implementation and testing only. No production
build, no Vercel deployment, no push to main, no live Supabase fetch or
write, no grant or RLS changes, no authentication changes. Report written
by the parent agent after independent verification of the implementation
and a clean re-run of the full test suite.

## Verdict

PASS on every acceptance check that can be tested locally. The old 50
percent row-count guard is gone, replaced by a validated sync that cannot
overwrite the good catalog with partial, malformed, or unexplained data.
All 28 local tests pass, and the real 494-tool catalog is byte-identical
before and after.

Live integration testing against real Supabase is BLOCKED until Task 04
resolves the 42501 anon-grant error. The suite proves the sync fails
correctly on a 42501 response.

## 1. Baseline recheck

| Item | Count | Source |
| --- | --- | --- |
| Local catalog (data/tools.json) | 494 tools | Verified by parent, 3 Dec 2026 |
| Supabase tools table | 494 tools | Last verified in Task 02B (FV-A, 3 Dec 2026); live re-verification is BLOCKED by the 42501 grant error, no live read was attempted |
| Artifact catalog | 565 tools | Daily watch report, 3 Dec 2026 |
| Supabase price_changes table | 12 records | Last verified in Task 02B (FV-C, 3 Dec 2026) |

The 71 newly discovered artifact tools were kept separate and were not
imported or published in this task. The 59 historical update records still
live only in data/tools.json updates arrays and were not reconciled.

## 2. Previous sync behavior (what was replaced)

`scripts/sync-from-supabase.mjs` (old version):

- One guard only: keep the local file if Supabase returned zero rows or
  fewer than 50 percent of the local count. A 300-row partial table passed
  that guard and would overwrite the good 494-tool file.
- No pagination: one request with limit=1000, so anything over 1,000 rows
  would silently truncate.
- mapRow dropped `website` and `logo_url`, so a sync would lose those
  columns (Task 01 P0).
- It wrote tools.json directly with no backup, no lock, and no staging.
  meta.json was updated best-effort in a try/catch, so the two files could
  end up inconsistent.
- Any fetch failure only warned and returned 0, so the build continued
  silently on stale or partial data.
- The Supabase URL and anon key were hardcoded in the script.
- `.gitignore` did not ignore `.env` files, and there was no `.env.example`.

## 3. New sync architecture

One CLI, `scripts/sync-from-supabase.mjs`, with reusable logic in
`scripts/sync-lib/`, dependency-free (node:fs, node:path, node:url, global
fetch only):

- `config.mjs`: mode parsing, `.env.local` then `.env` loading (tiny
  parser, no dependency, real environment values win), page size and
  timeout, service_role key refusal (JWT role claim, or `sb_secret_`
  prefix). Keys are never logged.
- `mapping.mjs`: `mapRow()` (Supabase snake_case to catalog camelCase),
  the verified-fact field list, canonical JSON for order-independent
  comparison (a missing key counts as null).
- `validate.mjs`: structural validation, comparison against local,
  approvals handling, meta consistency, stats computation.
- `fetch.mjs`: paginated REST fetch with Content-Range total verification,
  per-page timeout, and explicit 42501 handling.
- `files.mjs`: exclusive lock, recoverable backup, staged atomic writes,
  restore on failure, meta rebuild, temp cleanup.

Flow in validated and dry-run modes: load the local catalog, fetch all
pages, map rows, validate everything (structure, slug sets, counts, fact
changes), then either report (dry-run) or back up and write staged files
(validated). Any failure exits non-zero and leaves the original files
untouched. In offline mode the CLI fetches nothing and only validates the
local files.

## 4. Field mapping changes

mapRow now preserves every Supabase column that belongs in the catalog,
including `website` (as `website`) and `logo_url` (as `logoUrl`), plus
`official_url`, pricing, commercial-use info, verification timestamps,
alternatives, and update history. All existing frontend field names are
unchanged; website and logoUrl are appended after addedAt, so the change
is additive only and existing components keep working. Nulls are
preserved; nothing is invented. `created_at` and `updated_at` stay out of
the catalog file: they are server metadata, documented in mapping.mjs.

One deliberate rule: a field the local row does not carry at all (website
or logoUrl, which the current 494-tool file predates) is adopted from the
fetch without approval, because that is a field-mapping addition, not a
fact change. Once the field is present in the local file, later changes
to it need a new updates entry or an approval, like every other verified
fact. This is what lets the first validated sync after this change
succeed instead of failing on 494 website adoptions.

Correction to the implementation notes: the notes say 23 verified-fact
fields; the code compares 24 (the brief's 23 plus `updates`). Including
`updates` is correct: a new updates entry is what documents a change, and
removal of update history is separately refused unless approved. The
behavior is covered by tests; only the count in the notes was off.

## 5. Validation rules (all run before any write; every failure is reported)

- Pagination: pages fetched until a short page; Content-Range total, when
  present, must equal the fetched count; a total that changes between
  pages fails the sync.
- Expected count: fetched count must lie between (local minus approved
  deletions) and (local plus approved new slugs).
- Slugs: non-empty, unique, no duplicates; every local slug must be
  present unless approved for deletion; every fetched slug must already
  exist or be approved as new. A missing slug fails even at 99.8 percent
  of the count.
- Required fields and types: slug, name, category are non-empty strings;
  vendor, tagline, freeDetail, freeShort, paidLabel, commLabel, catchText,
  bestFor, officialUrl, website, logoUrl are strings or null; paidNum is a
  number >= 0 or null; hasFree and cardRequired are booleans; lastChecked
  and addedAt are valid YYYY-MM-DD dates, lastChecked not in the future.
- JSON arrays: freePros, freeCons, paidPros, paidCons, useCases are arrays
  of strings; alternatives entries are objects with string slug, name,
  category; updates entries are objects with a valid date string and a
  change string.
- commStatus must be one of na, no, yes, yes-caveat, paid. The `paid`
  value is preserved exactly. No semantic normalization is done anywhere.
- Pricing rule (narrow, as briefed): paidNum missing is a failure only
  when paidLabel is non-empty and does not mention custom.
- hasFree contradiction is a warning only, never a failure, using a
  documented text heuristic that produces zero warnings on the current
  494-tool catalog.
- Fact changes (field level, exact-match, changed in the Task 05B
  corrections, point 4, 4 Dec 2026): for each existing slug, fetched
  values are compared against local on the verified-fact fields. A
  change to a field is accepted ONLY if there is an explicit exact-match
  approval entry for it in data/sync-approvals.json, an object carrying
  all four of slug, field, previous value, and proposed value, with all
  four matching the actual change, OR the fetched row carries a NEW
  updates entry that explicitly documents that exact field change with
  the exact previous and proposed values, in the dashboard history
  format (`<Label> changed from "<old>" to "<new>"`). A label-only
  match, a generic updates entry, or an entry documenting the wrong
  values authorizes nothing. The old "slug:field" and "slug:*" string
  approval forms are REMOVED; a string entry authorizes nothing. The
  label phrases are exactly the labels buildHistoryText can emit
  (freeDetail, freeShort, paidLabel, paidNum, commStatus, commLabel,
  catchText, bestFor, website, logoUrl); fields with no label phrase
  need an explicit exact-match approval. Removing update history still
  needs an exact-match approval for the updates field (previous and
  proposed are the full updates arrays). Anything else fails the sync
  and lists every unexplained change, per field. The dry-run report
  shows the match basis per field (approval with the exact previous and
  proposed values, or the history text that documents the change).
- The sum of paidNum is never treated as a total subscription cost
  anywhere (pricing units and currencies differ). No such sum is computed.

## 6. Sync commands and modes

- `node scripts/sync-from-supabase.mjs --mode=dry-run` (or
  `npm run sync:dry-run`): fetch, validate, compare, report. Never writes.
  Exit 0 if the data would pass, non-zero otherwise.
- `node scripts/sync-from-supabase.mjs --mode=validated` (or the prebuild
  hook): fetch, validate fully, write only if every check passes. A
  failure exits non-zero and aborts the build. Never falls back to
  offline mode.
- `node scripts/sync-from-supabase.mjs --mode=offline` (or
  `npm run sync:offline`): fetch nothing, validate local files only.
- `npm run build:offline`: offline validation first, then `next build`,
  so an invalid local catalog still blocks the build.
- No `--mode` and no SYNC_MODE: usage help and exit 2. Never guesses.
- `npm run test:sync` runs the test suite.

Environment: SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and
SUPABASE_ANON_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY) are required in
dry-run and validated mode; a missing value fails with a clear error.
SYNC_PAGE_SIZE defaults to 1000, SYNC_TIMEOUT_MS to 30000, SYNC_DATA_DIR
overrides the data directory (used by the tests). `.env.example` holds
placeholders only. `.gitignore` now ignores `.env`, `.env.local`,
`.env.*.local`, `data/.sync.lock`, `data/backups/`, `data/.*.tmp`.

## 7. Backup and rollback procedure

- Before replacing files, the current tools.json and meta.json are copied
  to `data/backups/sync-<UTC timestamp>/`.
- New content is written to temp files in data/ (same filesystem), fsynced,
  verified to parse and match the validated snapshot, then renamed
  atomically over the originals. The written files are re-read and verified
  against the snapshot before success is reported.
- If any write or validation fails after the backup, the originals are
  restored from the backup and the sync exits non-zero. If the content is
  byte-identical to the existing files, no backup or write happens at all
  and the sync reports "already in sync".
- An exclusive lock file `data/.sync.lock` (created with `wx`, holding pid
  and timestamp) prevents overlapping syncs. The lock is acquired BEFORE
  the recovery journal is inspected (changed in the Task 05B
  corrections, point 4, 4 Dec 2026: the journal check used to run before
  the lock). A second process sees the live lock and refuses; it never
  recovers files while the first process is still active. The lock is
  held for the whole run and released on every exit path, including a
  journal-recovery failure. A lock is replaced ONLY when its recorded
  pid is dead (changed in Task 05B, 4 Dec 2026: the old 10-minute age
  rule is removed). If the pid is alive, a second run refuses. If the
  pid is missing, unparseable, or the lock file is corrupt, a second run
  refuses and reports that manual intervention is needed; a lock is
  never replaced on a guess. The lock is always released on exit.
  Dry-run takes no lock at all (changed in the Task 05B corrections,
  point 4): it never writes, so it must not create a lock file, and it
  runs no journal recovery. A live lock does not block a dry-run.
- Crash recovery journal (added in Task 05B, 4 Dec 2026): before either
  file is replaced in validated mode, a journal entry is written to
  `data/.sync-journal/` (gitignored) recording the operation, the
  snapshot id, and the pre-sync backup location. After both renames
  verify, the entry is marked complete and removed. On startup, in
  validated and offline mode, AFTER the lock is acquired, if an
  incomplete journal entry exists, both tools.json and meta.json are
  restored from the recorded pre-sync backup, verified against the
  backup checksums, and the recovery is reported. Dry-run never runs
  this check and leaves an incomplete entry untouched. A missing
  or corrupt backup fails with a clear manual-intervention error and
  writes nothing.
- tools.json and meta.json are generated from the same validated snapshot
  in one operation. meta.json stats are recomputed from the snapshot
  (total, withFree, noFreeAtAll, commercialBlocked, lastChecked as the max
  lastChecked); every other meta key (categories, newsletterSubscribers,
  updates with the 12 price-change entries, anything else) is preserved
  exactly, in its original order.

## 8. Modified and new files (all under ~/workspace/theaifact-site/)

- Modified: scripts/sync-from-supabase.mjs (rewritten CLI), package.json
  (prebuild plus sync:dry-run, sync:offline, build:offline, test:sync),
  .gitignore (env files, lock, backups, temp files).
- New: scripts/sync-lib/config.mjs, scripts/sync-lib/mapping.mjs,
  scripts/sync-lib/validate.mjs, scripts/sync-lib/fetch.mjs,
  scripts/sync-lib/files.mjs, scripts/sync.test.mjs,
  scripts/sync-test-results.txt, data/sync-approvals.json, .env.example.
- Not modified: data/tools.json, data/meta.json (fingerprints prove it),
  no other app files. The app/layout.jsx change visible in git status is
  parallel work from another chat (footer Admin link removal, uploaded to
  GitHub 3 Dec 2026 as commit 9b516bf), not this task. Nothing from this
  task was committed or pushed.

## 9. Test cases and actual results

Suite: `node --test scripts/sync.test.mjs` (node:test, no new
dependencies). A local HTTP server mimics the Supabase REST endpoint
(limit and offset pagination, Content-Range total, scripted errors,
malformed JSON, delays, 42501 bodies) and the real CLI runs as a child
process against a temporary data directory seeded with a copy of the real
494-tool catalog. Every failure scenario asserts with md5 fingerprints
that the original tools.json and meta.json are byte-identical afterwards.
Full output is in scripts/sync-test-results.txt (also copied to the Task
03 backup dir).

Parent verification: the suite was re-run twice by the parent, 28 pass,
0 fail both times. The Task 05B corrections (point 4, 4 Dec 2026) added
11 tests, bringing the suite to 54 pass, 0 fail.

| # | Scenario | Result |
| --- | --- | --- |
| 1 | Complete valid 494-tool catalog syncs, files match snapshot | PASS |
| 2 | Incomplete 300-tool response fails, files unchanged | PASS |
| 3 | Missing one slug fails even at 99.8 percent of the count | PASS |
| 4 | Empty database response fails, files unchanged | PASS |
| 5 | Duplicate slugs fail, files unchanged | PASS |
| 6 | Valid growth with approved new records (2 slugs) succeeds | PASS |
| 7 | Unapproved catalog deletions fail, files unchanged | PASS |
| 8 | Unexpected change to a verified fact (paidNum, no updates entry) fails, files unchanged | PASS |
| 8b | Same change WITH a new updates entry succeeds | PASS |
| 9 | 1050 rows sync completely across pages (page size 100) | PASS |
| 10 | Malformed JSON and invalid field types fail, files unchanged | PASS |
| 11 | HTTP errors and network timeouts fail, files unchanged (HTTP 500, timeout, connection refused) | PASS |
| 12 | Permission error 42501 fails, files unchanged | PASS |
| 13 | Website and logo preservation | PASS |
| 14 | Historical update preservation (71 updates entries, 12 meta updates) | PASS |
| 15 | Concurrent sync attempts (lock held, second run fails) | PASS |
| 16 | Failed file replacement and rollback (failure after backup; failure between renames; originals restored byte-identical) | PASS |
| 17 | Dry-run mode makes zero file modifications | PASS |
| 18 | Explicit offline mode succeeds with zero HTTP requests | PASS |
| 19 | Repeated successful sync with identical input is idempotent | PASS |
| + | No mode exits 2 with usage | PASS |
| + | Unknown mode exits 2 | PASS |
| + | Missing env vars fail in validated mode | PASS |
| + | service_role key is refused before any fetch | PASS |

Total: 28 tests, 28 pass, 0 fail.

Task 05B corrections, point 4 (4 Dec 2026), added 11 tests, 11 pass,
0 fail, bringing the suite to 54 pass, 0 fail:

| # | Scenario | Result |
| --- | --- | --- |
| 8i | Exact-match approval with the wrong previous value fails | PASS |
| 8j | Exact-match approval with the wrong proposed value fails | PASS |
| 8k | History entry with the right label but wrong values fails (both directions) | PASS |
| 8l | History entry with exact values succeeds, dashboard and trigger formats | PASS |
| 8m | Legacy "slug:field" string approval no longer authorizes | PASS |
| 8n | Legacy "slug:*" string approval no longer authorizes | PASS |
| 15g | Two simultaneous sync attempts: one runs, one refuses | PASS |
| 16g | Journal entry with a live lock is not recovered by a second process | PASS |
| 16h | Process killed mid-run (real SIGKILL): the next run succeeds | PASS |
| 16i | Stale lock is replaced before the journal is recovered | PASS |
| 17b | Dry-run with a journal entry and a live lock performs zero writes (whole-tree snapshot) | PASS |

The old "slug:field" and "slug:*" forms are removed, so tests 8e, 8f,
and 8h were updated to the exact-match object format, and the
documented-change fixtures (8b, 8c, and the shared
rowsWithDocumentedChange helper) were updated to the real dashboard
history format with exact previous and proposed values.

Two bugs were found and fixed during development, both caught by tests
and smoke runs: local rows lacking website/logoUrl keys failed structural
validation (a missing key now counts as null), and the same absence made
every row look changed in fact comparison (fields absent locally are now
adopted once, then protected).

## 10. Before-and-after catalog fingerprints

| File | Before Task 03 | After Task 03 |
| --- | --- | --- |
| data/tools.json | c1ecc4069158ab81a62aa1387ad921c9 | c1ecc4069158ab81a62aa1387ad921c9 |
| data/meta.json | 35296c9556832d54efe3797ccf2d03a1 | 35296c9556832d54efe3797ccf2d03a1 |

Result: byte-identical. The original 494-tool catalog is unchanged.
Fingerprints are also in
~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task03-2026-12-03/fingerprints.txt.

## 11. Known limitations

- The hasFree contradiction check is a text heuristic and a warning only;
  it can warn on ambiguous wording and can miss a contradiction phrased
  unusually. It never blocks a sync.
- The paidNum rule only fires when paidNum is missing entirely; a wrong
  but present paidNum is caught only by the fact-change rule (which needs
  a local baseline to compare against).
- A two-file rename is not a single atomic operation. A crash between the
  tools.json and meta.json renames is now repaired by the crash recovery
  journal (added in Task 05B, 4 Dec 2026): the next run restores both
  files from the pre-sync backup and reports the recovery. The test
  suite proves that path (interrupted-write tests 16c-16f).
- A lock is replaced only when its recorded pid is dead (changed in
  Task 05B, 4 Dec 2026: the 10-minute age rule is removed). A live pid
  is never replaced, and a missing, unparseable, or corrupt lock is
  never replaced on a guess; both cases refuse with a clear error.
  The lock is acquired BEFORE the recovery journal is inspected
  (changed in the Task 05B corrections, point 4, 4 Dec 2026), so a
  second process with a live lock never recovers files while the first
  process is still active. Dry-run takes no lock and runs no journal
  recovery, so it performs zero writes even with a journal entry
  present and a lock held by another process.
- The 71 new artifact tools were not imported. They need the documented
  publishing workflow: add their slugs to data/sync-approvals.json
  allowNewSlugs only after verification, then run a validated sync.
- The 59 historical update records still live only in data/tools.json
  updates arrays; they were not reconciled here.

## 12. Remaining blockers

- **Live integration testing: BLOCKED until Task 04.** The anon and
  authenticated roles hold no SELECT grant on public.tools, so the REST
  read path returns Postgres error 42501, and the sync correctly refuses
  to proceed. Grants and RLS are Task 04 scope and were not changed here.
  No live fetch was attempted in this task.
- **Vercel build environment: action needed before these files are
  uploaded.** The prebuild hook in validated mode now needs SUPABASE_URL
  and SUPABASE_ANON_KEY set in the build environment, or the build fails
  loudly by design. On Vercel, set those two variables, or use
  `npm run build:offline` to build from the last known good local catalog.
  The footer fix uploaded today (commit 9b516bf) deployed fine because it
  used the old prebuild script; the new requirement only applies once the
  Task 03 files reach GitHub.

## 13. Acceptance checks

| Check | Result |
| --- | --- |
| Incomplete data cannot overwrite the valid catalog | PASS (tests 2, 3, 4, 10, 11, 12) |
| Missing existing records are detected regardless of the row-count threshold | PASS (test 3: one missing slug at 99.8 percent fails) |
| Unexpected fact changes cannot be silently published | PASS (tests 8, 8b) |
| Required fields are preserved (website, logoUrl, timestamps, alternatives, update history) | PASS (tests 13, 14) |
| Historical information remains intact | PASS (test 14: 71 updates entries and 12 meta updates survive) |
| File updates are recoverable | PASS (tests 16, 15) |
| All required local tests pass | PASS (28/28, re-run twice by the parent) |
| The original 494-tool catalog remains safe | PASS (fingerprints byte-identical) |
| Production remains untouched | PASS (no build, no deploy, no push) |
| Live integration testing against real Supabase | BLOCKED until Task 04 (42501) |

## 14. Production deployment status

Untouched. No build was run, nothing was deployed to Vercel, nothing was
pushed to GitHub from this task. Local git HEAD is still 21073ef. The only
GitHub commit today was the unrelated footer Admin link removal (commit
9b516bf), ordered separately by the user in another chat.

## 15. Evidence locations

- This report: ~/workspace/theaifact-site/docs/PHASE-1-TASK-03-SYNC-PROTECTION.md
- Implementation: ~/workspace/theaifact-site/scripts/sync-from-supabase.mjs and scripts/sync-lib/
- Tests: ~/workspace/theaifact-site/scripts/sync.test.mjs and scripts/sync-test-results.txt
- Backup dir: ~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task03-2026-12-03/
  (fingerprints.txt, sync-test-results.txt, implementation-notes.md)

## 16. Addendum: files went live 3 Dec 2026 (evening)

This section was added after the task, because the status in sections 13
and 14 changed. Task 04 finished first (the 42501 was fixed and the
dry-run sync passed), then the user approved uploading these files.

- Vercel: SUPABASE_URL and SUPABASE_ANON_KEY set for Production, Preview
  and Development before any code was pushed.
- GitHub: all Task 03 files uploaded, repo 126 to 136 commits (rewritten
  sync script, 5 sync-lib modules, test suite, package.json with validated
  prebuild, .gitignore, .env.example, data/sync-approvals.json). One
  device-browser upload failed on the .gitignore file grant
  (file_unavailable); the last 3 files went up via the cloud browser.
- Latest Vercel deployment: Ready, 28s, current Production, built from
  commit 5051a23. Live site verified: 494 tools, facts checked 2026-12-02.
- Manifest:
  ~/workspace/goals/ai-tools-facts-directory/hidden_files/github-sync-2026-12-03-task03.md
