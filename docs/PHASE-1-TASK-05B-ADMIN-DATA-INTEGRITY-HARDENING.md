# Phase 1, Task 05B: Admin and Data Integrity Hardening

Date: 4 December 2026.
Scope: improve the existing admin dashboard and harden data integrity,
continuing from the Task 03 sync protection and the Task 05 dashboard.
The dashboard was NOT rebuilt. Nothing in this task was deployed,
pushed to GitHub, applied to production, or run as a production build.
All migrations in this task are PREPARED ONLY and need separate approval.

Final corrections (4 December 2026) are recorded in section 16. They
resolve the remaining issues from this report, including the 390px
overflow. All seven corrections points pass; the updated browser suite
is 36 of 36 and the full regression total is 493 of 493.

## Verdict

All six hardening points are implemented locally and tested. The
browser test found one real responsive defect (see point 7). Four
prepared migrations are waiting for approval. The dashboard code is
local only until it is deployed, and it must NOT be deployed before
the is_admin migration is applied, or the admin will be locked out
of the dashboard with a clean "not enabled" denial.

- Point 1, admin authorization: PASS
- Point 2, verification dates: PASS
- Point 3, transactional price history: PASS
- Point 4, tool and submission management: PASS
- Point 5, public forms: PASS
- Point 6, prebuild sync hardening: PASS
- Point 7, real browser testing: PASS with 1 FAIL (one responsive defect)
- Point 8, regression and security: PASS

## 1. Baseline recheck

Canonical catalog fingerprints are unchanged throughout this task:
data/tools.json md5 c1ecc4069158ab81a62aa1387ad921c9, data/meta.json md5
35296c9556832d54efe3797ccf2d03a1. The .env.local file is unchanged
(600, 119 bytes, md5 4d560a4d43d1e02965f5d1ef1dea4e45, publishable
SUPABASE_URL and SUPABASE_ANON_KEY only). The three backup schedules
are unchanged and enabled: theaifact-daily-backup (daily 04:00 Asia/Dhaka),
theaifact-daily-backup-check (daily 05:00), theaifact-weekly-drive-upload
(weekly Sunday 09:00). No backup schedule was modified or deactivated.

## 2. Point 1: admin authorization: PASS

The unreliable authorization check is gone. probeAdminAccess (which
treated a successful site_settings query as proof of admin access) was
removed from lib/admin-utils.js and components/AdminDashboard.jsx; no
dead path remains.

New behavior (checkAdminAccess in lib/admin-utils.js):
- It calls only supabase.rpc("is_admin"). It never reads a table.
- It returns admin only when the RPC result is exactly true.
- It returns denied on false, and error on any other outcome (RPC
  error, null or ambiguous result, thrown exception).
- When the is_admin function does not exist yet in production (it does
  not, until the migration is approved and applied), the RPC fails with
  function-not-found (PGRST202 / 404) and the check returns a clean
  denial with the message "Admin verification is not available yet:
  the is_admin check has not been enabled. Contact the site owner."
  The dashboard shows that message on the access-denied screen. It
  does not crash and does not fall back to the old probe.
- Access is denied by default. Editable user metadata is never trusted.
  Expired sessions clear the admin state through onAuthStateChange,
  and a getSession failure shows a retry screen. No dashboard data
  query runs before authorization is confirmed.
- RLS stays the real security boundary. This is stated in code comments
  and in the component: the frontend check only decides what the
  browser shows; it grants nothing.

Prepared migration: 01-is-admin-function.sql in the evidence dir
(see section 11). It creates public.is_admin() as a SECURITY INVOKER
function that compares auth.uid() to the admin UID allowlist server
side, returns false (never NULL) for an anonymous caller, revokes
EXECUTE from PUBLIC, and grants EXECUTE only to anon and authenticated.
It is NOT applied to production.

Tests: 9 new tests in scripts/admin-dashboard.test.mjs cover true,
false, null, ambiguous values, two function-not-found variants, another
RPC error, a thrown error, and that the check never queries
site_settings. The isolated migration test (see section 11) adds 18
checks: the admin UID returns true, an ordinary user UID returns false,
an anonymous caller returns false, the function is not a security
definer function, EXECUTE is granted to anon and authenticated but not
to PUBLIC, the function never returns NULL, and the rollback removes it.

## 3. Point 2: verification dates: PASS

Editing a tool no longer changes last_checked. saveToolFacts in
lib/admin-utils.js preserves the existing verification date for
unrelated edits. The date advances only when the admin explicitly
ticks re-verify AND supplies a valid http(s) source URL, in which case
last_checked is set to today and the source is recorded in the tool's
updates history entry. A re-verify without a source is refused before
any write. The save patch includes only the fields the admin actually
changed (plus last_checked only on an approved re-verify). History is
append-only: at most one new row is added, existing updates entries
are never rewritten or dropped.

New validateLastChecked(date, addedAt) rejects a date that is not a
real YYYY-MM-DD date, a date in the future, or a date before the tool
was added. The ToolDetail UI now says the checked date only advances
when a source is supplied, and shows an inline warning when re-verify
is ticked without a source.

Tests: the admin-dashboard suite covers an unrelated edit leaving
last_checked unchanged, a re-verification with a source advancing the
date and recording the source, a re-verification without a source
being refused, and future, invalid, and before-added_at dates being
refused. The browser test confirms the behavior in the real dashboard:
ticking re-verify without a source shows the warning, and saving is
refused with "Re-verification requires a source URL. Supply the
official page you checked, then try again." with no write.

## 4. Point 3: transactional price history: PASS

The prepared trigger migration from the Task 05 evidence dir was
reviewed, tested, and fixed. Three defects were found, each reproduced
first, then fixed:
1. change_date used coalesce(new.last_checked, current_date). With
   point 2 no longer advancing last_checked, a fact change wrote a
   history row dated the old verification date (reproduced: 2026-12-01
   while today was 2026-12-04). Fixed to current_date.
2. Plain IS DISTINCT FROM treated NULL and '' as different, so the
   dashboard normalising a value to '' wrote a spurious history row
   (reproduced). Fixed with coalesce(value, '') IS DISTINCT FROM;
   paid_num still compares numerically.
3. History text was unquoted while the dashboard JSON-quotes values.
   Fixed with to_jsonb(...)::text. Field labels already matched the
   dashboard FACT_FIELDS labels exactly.

One deliberate difference remains: the trigger cannot add the
"(source:...)" suffix, because the source is a dashboard form field,
not a tools column.

Final files in the evidence dir: 02-price-history-trigger-final.sql
(9192 bytes) and 02-price-history-trigger-rollback.sql (drops the
trigger and function only; history rows are kept). Both are PREPARED
ONLY. The trigger is NOT applied to production and is NOT activated
live.

Isolated test: 43 checks, 43 PASS, 0 FAIL, in a fresh PostgreSQL 17.12
fixture built from the Task 04 schema and the master seed (counts
494/12/0/0/2, sequences 14/13/18). The checks cover idempotency
(applying twice creates one trigger and one function), a fact change
without advancing last_checked (one row, change_date is today,
last_checked stays), a last_checked-only update (no row), an identical
re-apply (no duplicate), NULL and empty handling, paid_num handling,
a failed catalog update (no history row, tool unchanged), a failed
history write (the trigger failure aborts the transaction, so the tool
update does not happen), rollback (trigger and function gone, further
updates log no row, test history rows kept, tool updates still work),
and re-apply after rollback. The 12 pre-existing history rows are
byte-identical before and after (md5 b4b1aad8738283b17da6aed3bbddd3ae).

Coordinated dashboard change required in the same release as the
migration (documented in task05b-point3-notes.md, NOT done here):
saveToolFacts must lose its price_changes insert block, the historyError
path, and the historyWritten and historyError return fields. Do not
apply the migration without that code change, and do not ship that code
change without the migration.

## 5. Point 4: tool and submission management: PASS

- Website and logo_url are editable in ToolDetail (added to FACT_FIELDS
  as url inputs), validated with isValidHttpUrl. An empty value stores
  null. Unchanged values are never in the save patch.
- Partial edits are enforced: the save patch includes only the fields
  the admin actually changed. A one-field change produces a patch with
  exactly that field. paid_num is stored numerically.
- Duplicate slugs are prevented: the addTool slug check now uses
  .ilike("slug", slug), so it is case-insensitive on the normalized
  slug. Tested with an existing "ChatGPT" blocking a new "chatgpt".
- Submission approval is separate from tool creation and publication.
  approveSubmission sets status to approved with a note and may prefill
  the Add Tool form, but it does not create the tool and does not mark
  anything published. Tool creation is a separate explicit action.
- A submission is marked published only after independent confirmation.
  New markSubmissionPublished(db, submissionId, slug) first selects the
  tool by slug, returns an error and sets nothing if it does not exist,
  and only then updates the submission with published_slug and
  published_at (today). A "Mark published" button with a slug input
  appears only for approved submissions.
- Failed saves keep the form state: a failed saveToolFacts or addTool
  does not mutate the form, and the component error paths do not reset
  the form. The error is shown and a retry is possible.
- Destructive actions have confirmation: tool delete uses
  window.confirm, submission reject has a confirm step, and newsletter
  subscriber delete uses window.confirm.

Prepared migration: 04-submission-published-columns.sql in the evidence
dir (see section 11). It adds published_slug (text) and published_at
(date) to public.submissions, plus two CHECK constraints:
submissions_published_pair (both columns set together or both NULL)
and submissions_published_not_pending (a pending submission cannot
carry a published slug, so a public insert, which must be pending,
cannot fake a published marker). No RLS or grant change. It is NOT
applied to production. Until it is applied, markSubmissionPublished
fails live (the columns do not exist) and the dashboard shows an error;
no submission is marked published.

## 6. Point 5: public forms: PASS

- (a) Email enumeration: saveSignup returns the same generic success
  response for a duplicate email as for a new subscription, and the
  newsletter form shows one generic message for both. No "already
  subscribed" message exists. Honest limit: a direct API caller still
  sees the 23505 duplicate error; closing that needs the server
  endpoint (see (f)).
- (b) Empty or invalid names and URLs: validateSubmission rejects
  empty or whitespace-only names, empty URLs, and non-http(s) URLs.
  The form shows a clear error and keeps the entered values.
- (c) User-controlled created_at and privileged fields: the submit page
  no longer sends status, created_at, or reason; buildSubmissionPayload
  drops those keys even if present. Database defaults were verified
  (status default 'pending', created_at default now()). The Task 04
  policy was read back and confirmed: submissions public insert has
  WITH CHECK (status = 'pending' and reason is null). Pre-migration
  residual confirmed and fixed by the prepared migration: a public
  insert could set a future created_at; the migration adds a created_at
  CHECK for both tables.
- (d) Moderation bypass: verified in an isolated PostgreSQL 17 test
  (not live Supabase). As role anon, an insert with status='approved'
  and a reason is DENIED, approved with no reason is DENIED, pending
  with a reason is DENIED, and a normal insert SUCCEEDS with status
  pending, reason NULL, and created_at set. The bypass stays denied
  after the migration and after the rollback.
- (e) Length limits: name 100, email 254, URL 2048, category 100,
  notes 2000. Enforced client-side in both forms and in the prepared
  migration. Tests assert at-limit passes and one-over fails.
- (f) Rate limiting and bot protection: the site is a static export
  with no server runtime, so true server-side rate limiting needs a
  server endpoint. Implemented now (client side, pure functions in
  lib/public-forms.js): a honeypot field (filled means the submission
  is silently treated as a generic success), a 3-second minimum
  time-to-submit, and a submit throttle (the button is disabled while
  submitting and a repeat within 5 seconds is ignored). A server
  endpoint is DESIGNED, not built: server-endpoint-design.md proposes
  two Supabase Edge Functions (/newsletter-signup, /submit-tool) with
  validation, per-IP and per-email rate limits, hashed-IP counting,
  and server-side inserts. No credential or key is in the design doc.
  It needs separate approval before it is built or deployed.
- (g) Spreadsheet formula injection: csvEscape moved to
  lib/admin-utils.js and used by the newsletter CSV export (the only
  CSV export in the dashboard). Every exported cell starting with =,
  +, -, @, tab, or carriage return gets a leading single quote so a
  spreadsheet does not execute it as a formula. Tested with =2+2,
  @SUM(A1:A2), +cmd, -2+3, and tab and carriage-return prefixed values,
  plus comma and quote handling.

Prepared migration: 03-public-form-validation.sql in the evidence dir
(see section 11). It adds 8 idempotent CHECK constraints: newsletter
email format and length, submissions name non-empty and length, URL
http(s) and length, category length, notes length, and created_at not
in the future on both tables. No RLS, grant, role, or default is
changed. Pre-check queries for existing rows are in the migration
header and must run before applying to production. Isolated test: 37
checks, 37 PASS, 0 FAIL, including the migration applied twice
(idempotent), the rollback (0 of 8 constraints remaining, previously
blocked inserts succeed again), and the rollback applied twice.

Tests: scripts/public-forms.test.mjs, 29 tests, 29 pass.

## 7. Point 6: prebuild sync hardening: PASS

All three known Task 03 limitations are resolved in
scripts/sync-from-supabase.mjs and scripts/sync-lib/.

(a) Field-level approvals. A new updates entry no longer authorizes
unrelated changes. A change to a verified-fact field is accepted ONLY
if there is an explicit approval entry for that exact slug:field in
data/sync-approvals.json, OR the fetched row carries a NEW updates
entry that explicitly documents that exact field change. The entry text
is parsed against a label-phrase map (FIELD_LABEL_PHRASES, exported
from validate.mjs): freeDetail "Free detail", freeShort "Free (short)",
paidLabel "First paid plan", paidNum "First paid price" and "First paid
price (number)", commStatus "Commercial use on free", commLabel
"Commercial label", catchText "Catch", bestFor "Best for", website
"Website", logoUrl "Logo URL". Fields with no phrase (name, category,
vendor, tagline, hasFree, cardRequired, freePros, freeCons, paidPros,
paidCons, useCases, alternatives) need explicit approval. The updates
field is self-documenting (a new entry IS the change) but authorizes no
other field. History removal still needs an exact-match approval for
the updates field. Per-field acceptance is recorded (fieldAcceptance
map: approval, updates-entry, or failed; acceptedVia "mixed" when ways
differ, "failed" when any field fails). data/sync-approvals.json now
documents the rule and the map in a _readme, and the dry-run report
prints per-field detail.

CORRECTION (Task 05B corrections, point 4, 4 Dec 2026): approvals are
now EXACT-MATCH. An approval entry must be an object carrying all four
of slug, field, previous value, and proposed value, and a change is
accepted only when all four match the actual change. The "slug:field"
and "slug:*" string forms are REMOVED; a string entry authorizes
nothing. The updates-entry path is exact too: the entry text is parsed
for the label phrase AND the exact previous and proposed values in the
dashboard history format (`<Label> changed from "<old>" to "<new>"`),
and a label-only match or a wrong value authorizes nothing. The
dry-run report shows the match basis per field. See the corrections
evidence dir point4/ for the implementation notes and test output.

(b) Crash recovery. A recovery journal at data/.sync-journal/
(gitignored) is written before either file is replaced in validated
mode, recording the operation, the snapshot id, the pre-sync backup
location, and the staged snapshot and backup checksums. After both
renames verify, the entry is marked complete and removed. checkJournal
runs at the start of main in sync-from-supabase.mjs, AFTER the lock is
acquired (lock-before-journal, Task 05B corrections point 4; it used
to run before the lock): if an incomplete journal entry exists, BOTH
tools.json and meta.json are restored from the recorded pre-sync
backup, verified against the backup checksums, and the recovery is
reported. A missing or corrupt backup fails with a clear
manual-intervention error and writes nothing. Dry-run never runs the
journal check and never takes a lock: it performs zero writes even
with a journal entry present and a lock held by another process.

(c) Lock protection. The 10-minute age rule is removed from files.mjs.
A lock is replaced ONLY when its recorded pid is dead. A live pid is
refused. A missing, unparseable, or corrupt lock file is refused with
a manual-intervention message and never replaced on a guess. Exclusive
creation with wx is unchanged. The lock is acquired before the journal
is inspected, and is released on every exit path including a
recovery failure, so a second process never recovers files while the
first process is still active.

Tests: node --test scripts/sync.test.mjs, 54 tests, 54 pass, 0 fail
(43 before the corrections plus 11 new in point 4: 8i-8n exact-match
approvals, 15g simultaneous syncs, 16g-16i lock-before-journal and
interrupted processes, 17b dry-run zero-write proof). Interrupted-write
tests use SIGKILL hooks: a crash after the tools.json rename left a
provably mixed catalog (tools.json new, meta.json old) plus one
incomplete journal entry, and the next run recovered and applied the
new snapshot fully; a crash after the journal write left fingerprints
byte-identical to the pre-sync backup after recovery; a missing backup
and a corrupt backup both fail clearly with no writes and the journal
entry left in place. The catalog is unchanged (fingerprints match) and
the 71 updates entries and the 12 price-change records are intact.

The Task 03 report was updated to match the new behavior:
docs/PHASE-1-TASK-03-SYNC-PROTECTION.md sections 5 (fact-change rule),
7 (lock rule and journal), and 11 (crash window and lock limitations).
No em dashes were introduced.

## 8. Point 7: real browser testing: PASS with 1 FAIL

The dashboard was tested in a real headless browser on this VM, in an
isolated local environment, with fixture and mock Supabase data. Never
against production and never against the live Supabase project.

Browser installation: Playwright 1.65.2 was installed as a dev
dependency. The Playwright Chromium download failed twice from this VM
(the CDN download reached 90 percent and the server closed the
connection, and a retry stalled). Google Chrome was installed directly
from Google's CDN instead (152,350,628 bytes, about 80 seconds) with
dpkg: Google Chrome 158.0.8127.107 at /usr/bin/google-chrome.
Playwright drives it with executablePath. The install steps are
recorded in browser-05b-implementation-notes.md so they are
reproducible after a VM replacement.

Test setup: the Next.js dev server ran locally on port 3107 (GET /admin/
returns HTTP 200; the server was stopped after the tests). The test
script is scripts/browser-admin-05b-test.mjs (also in the evidence dir).
Supabase is fully mocked: a fake session is seeded in localStorage, and
every request to the Supabase URL is intercepted with page.route and
answered from small fixture data (3 tools, 2 submissions, 3 subscribers
with fake emails only, 2 price changes, 2 site settings rows). The mock
answers the is_admin RPC (true, false, or function-not-found, per
scenario), the REST table queries (with PostgREST-style filtering and
Content-Range counts), and the auth token endpoint. Two mock defects
were found and fixed during testing (both in the mock, not in the
dashboard): the CORS headers needed for Content-Range to be readable,
and the single-object response a .single() query expects.

Results: 26 checks, 25 PASS, 1 FAIL, 0 BLOCKED. Full results in
browser-05b-test-results.json. Screenshots: 14 PNG files in the
evidence dir (one per viewport plus the key flows), all using fixture
data with fake emails only.

PASS (25): the login form renders with no session; a failed login shows
an error and keeps the form; a successful login reaches the dashboard;
11 statistics cards render with the correct fixture counts (3 total, 2
free, 1 no free, 0 blocked, 1 allowed, 1 allowed with conditions, 1
not confirmed, 0 paid only, 3 subscribers, 1 pending submission, 2
price changes this month); the Tools section lists the fixture tools
and search filters the list; ToolDetail shows website and logo URL
fields, ticking re-verify without a source shows the warning, and
saving with re-verify and no source is refused with no write; Add Tool
renders; Submissions, Newsletter, Price Changes, and Site Settings all
render their fixture data; logout returns to the login form; an
ordinary user (RPC false) sees "Access denied" and no dashboard data
is loaded; a missing is_admin function (RPC PGRST202 / 404) shows the
clean "not enabled" denial, no crash, and no dashboard data is loaded;
at 390px and 768px the dashboard loads and the Dashboard section has
no horizontal page overflow; at 768px the Tools section has no
horizontal page overflow.

FAIL (1): the Tools section at 390px has horizontal page overflow
(116px). The .admin-main flex item is 482px wide in a 390px viewport
while its parent .admin-shell is 342px. Root cause: .admin-main has
min-width auto (the flexbox default), so it refuses to shrink below
the min-content width of its contents, which is driven by the tools
table's natural width. The table sits inside .admin-table-wrap
(overflow-x: auto) but the .admin-main still will not shrink, so the
whole main column overflows and the publishing banner text is cut off
at the right edge (visible in admin-390-tools.png). This is a
pre-existing Task 05 responsive defect, not a Task 05B regression: the
.admin-main and .admin-table-wrap CSS were not changed by Task 05B.
The standard fix is min-width: 0 on .admin-main, so the flex item can
shrink and the table scrolls inside its wrap. That fix is NOT applied
here; it changes the dashboard CSS and needs a separate decision.

NOT tested in the browser: a live Supabase Auth sign-in (no real
credentials are used in tests; the login flow is tested against the
mocked token endpoint only; the real sign-in was already verified end
to end in Task 04). Saving, adding, approving, or deleting against a
real database (the mock records the write attempts and answers success;
the write paths are covered by the 107 unit tests). The is_admin RPC
against the live database (the function does not exist in production
yet; the RPC behavior is tested against the mock in three modes).

VM replacement during this task: the VM was replaced between the first
browser run and the final regression re-run. The replacement wiped the
PostgreSQL client, the pgtest user, the /home/pgtest server binaries,
and the Google Chrome binary. All four were restored with the
documented procedures (restore-client.sh and restore-pg-server.sh for
PostgreSQL; the Chrome .deb download and dpkg install) and the browser
test was re-run on the restored environment with the identical result
(25 PASS, 1 FAIL, 0 BLOCKED). The Playwright npm package survived
because it lives in the workspace node_modules.

## 9. Point 8: regression and security: PASS

All suites were re-run sequentially (never in parallel) after all
changes, on the restored environment. Total: 244 tests, 244 pass,
0 fail.

- backup: 19 pass, 0 fail
- backup-06b: 17 pass, 0 fail
- backup-06c: 10 pass, 0 fail
- backup-pgdump: 19 pass, 0 fail
- sync: 43 pass, 0 fail
- admin dashboard: 107 pass, 0 fail
- public-forms: 29 pass, 0 fail

Confirmations:
- The backup engine remains functional. The backup-pgdump suite
  includes the end-to-end backup:create --pg-dump run and the
  private-snapshot cross-check test.
- The backup schedules are unchanged (listed in section 1).
- The backup_reader role retains its intended read-only access,
  verified by a direct connection as backup_reader with verify-full
  TLS: reads succeed (tools 494, price_changes 12, policies 12) and
  a write is denied with permission denied for table tools. The role
  was not changed.
- The catalog files are unchanged (fingerprints in section 1).
- The prepared migrations have safe rollback procedures, each tested
  in isolation (see section 11).
- No existing functionality regressed. One failure appeared during the
  final re-run and was an environment loss, not a code regression:
  the backup-pgdump suite failed 12 pass and 7 fail while the
  PostgreSQL binaries were missing after the VM replacement (the
  fixture server could not start because the pgtest user did not
  exist). After restore-client.sh and restore-pg-server.sh, the suite
  returned to 19 pass and 0 fail, and the migration isolated test
  returned to 39 pass and 0 fail. The backup suites that use pglite
  (backup, backup-06b, backup-06c) never failed, because pglite lives
  in node_modules.
- /tmp is clean after the runs (4 percent used, 0 leaked bkp-* dirs).
- .env.local is unchanged (see section 1).

## 10. Modified files

All under ~/workspace/theaifact-site/ unless noted. No production
file was changed. The dashboard code and the sync code are local only
until they are deployed.

- lib/admin-utils.js (new in the working tree; Task 05 code plus the
  Task 05B changes): checkAdminAccess (RPC only), verification-date
  rules and validateLastChecked, website and logo_url in FACT_FIELDS,
  partial save patches, markSubmissionPublished, deleteTool, csvEscape.
- components/AdminDashboard.jsx: RPC admin check and denial screens,
  re-verify UI and warning, website and logo URL fields, "Mark
  published" button for approved submissions, delete confirmation.
- lib/public-forms.js (new): validateSubmission, buildSubmissionPayload,
  honeypot, minimum time-to-submit, submit throttle, length limits.
- lib/newsletter.js: duplicate subscriptions return the same generic
  success as a new subscription.
- components/NewsletterBox.jsx: generic success message for both new
  and duplicate signups.
- app/submit-a-tool/page.jsx: no longer sends status, created_at, or
  reason; client-side validation and length limits.
- scripts/sync-from-supabase.mjs: journal check at startup, lock and
  reporting changes.
- scripts/sync-lib/validate.mjs: field-level approvals with the
  label-phrase map.
- scripts/sync-lib/files.mjs: crash recovery journal and the new lock
  rule (replace only when the pid is dead).
- scripts/sync-lib/config.mjs: two test-mode flags for the journal and
  lock tests.
- scripts/sync.test.mjs: 15 new tests (8c-8h, 15b-15f, 16c-16f).
- scripts/admin-dashboard.test.mjs: 107 tests (was 69 in Task 05).
- scripts/public-forms.test.mjs (new): 29 tests.
- scripts/browser-admin-05b-test.mjs (new): the Playwright browser test
  for point 7.
- data/sync-approvals.json: readme only (the approval arrays are still
  empty).
- .gitignore: added data/.sync-journal/.
- package.json and package-lock.json: playwright 1.65.2 added as a dev
  dependency for the browser test only.
- docs/PHASE-1-TASK-03-SYNC-PROTECTION.md: sections 5, 7, and 11
  updated to the new sync behavior (field-level approvals, journal,
  lock rule).

## 11. Prepared migrations and rollback test results

All four migrations live in the evidence dir
(~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task05b-2026-12-04/).
None is applied to production. Each has a rollback, and each rollback
was tested in isolation. None of them changes an RLS policy or a grant,
except the is_admin migration, which grants EXECUTE on the new function
only.

- 01-is-admin-function.sql and 01-is-admin-function-rollback.sql
  (point 1). Creates public.is_admin() (SECURITY INVOKER, compares
  auth.uid() to the admin UID allowlist, returns false never NULL for
  an anonymous caller, EXECUTE revoked from PUBLIC and granted only to
  anon and authenticated). Rollback drops the function. Isolated test:
  run-isolated-pg-test-05b-migrations.sh, 18 of the 39 checks cover
  this migration (apply, apply twice, admin true, ordinary user false,
  anonymous false, not a security definer function, EXECUTE grants,
  never NULL, rollback, rollback twice, re-apply). All pass.
- 02-price-history-trigger-final.sql and
  02-price-history-trigger-rollback.sql (point 3). The trigger writes
  the history row in the same transaction as the tool update. Rollback
  drops the trigger and function only; history rows are kept. Isolated
  test: test-final-trigger.sh, 43 checks, 43 PASS, 0 FAIL, including
  rollback and re-apply after rollback. The 12 pre-existing history
  rows are byte-identical before and after.
- 03-public-form-validation.sql and
  03-public-form-validation-rollback.sql (point 5). Eight idempotent
  CHECK constraints (email format and length, name, URL, category,
  notes, created_at not in the future on both tables). Rollback removes
  all 8 constraints. Isolated test: run-isolated-pg-test.sh, 37 checks,
  37 PASS, 0 FAIL, including the migration applied twice, the rollback
  (0 of 8 constraints remaining), and the rollback applied twice.
- 04-submission-published-columns.sql and
  04-submission-published-columns-rollback.sql (point 4). Adds
  published_slug (text) and published_at (date) to public.submissions
  plus two CHECK constraints (both columns together or both NULL; a
  pending submission cannot carry a published slug). Rollback drops
  the constraints and the columns; submission rows survive. Isolated
  test: run-isolated-pg-test-05b-migrations.sh, 21 of the 39 checks
  cover this migration (apply, apply twice, column types, constraints
  exist, NULL defaults, public insert cannot fake a published marker,
  pair constraint, not-pending constraint, admin can set both on an
  approved submission, rollback, rollback twice, re-apply). All pass.
  One fix during testing: plain ADD CONSTRAINT is not idempotent, so
  the constraints are now added inside DO blocks that check
  pg_constraint first.

The is_admin and published-columns migrations were prepared in this
task because the dashboard agent rewrote the client code without
preparing them. The admin UID appears only inside the is_admin
migration SQL file itself (internal, local only, never uploaded to
GitHub) and in the test script that must simulate the admin caller.
It appears in no report, no notes file, and no screenshot.

## 12. Remaining blockers and changes requiring production approval

These are the changes that need the owner's separate approval before
anything goes live. Nothing below has been applied or deployed.

1. is_admin migration (01-is-admin-function.sql). BLOCKED on approval.
   Until it is applied, the new dashboard code shows the clean "not
   enabled" denial live. Do NOT deploy the dashboard before this
   migration is applied, or the admin will be locked out.
2. Published-columns migration (04-submission-published-columns.sql).
   BLOCKED on approval. Until it is applied, markSubmissionPublished
   fails live and no submission can be marked published.
3. Price-history trigger migration
   (02-price-history-trigger-final.sql). BLOCKED on approval, and it
   must ship in the same release as the coordinated dashboard change
   (saveToolFacts must lose its price_changes insert block). Do not
   apply one without the other.
4. Public-form-validation migration (03-public-form-validation.sql).
   BLOCKED on approval. The pre-check queries in the migration header
   must run before applying to production.
5. Server-side public-form endpoint (Edge Functions design). BLOCKED
   on approval to build. Until it exists, a direct API caller can
   still see the duplicate-email 23505 error (email enumeration) and
   no server-side rate limiting exists. The client-side measures
   (honeypot, minimum time-to-submit, submit throttle) are in place.
6. The 390px Tools overflow. FAIL in the browser test. The standard
   fix (min-width: 0 on .admin-main) is not applied; it changes the
   dashboard CSS and needs a separate decision.
7. Live browser sign-in and live RPC were not tested (mocked only).
   The real sign-in was verified end to end in Task 04, and the RPC
   behavior is tested against the mock in three modes. A live check
   after the migrations are applied is still needed before the
   dashboard is called verified live.

## 13. Acceptance checks

- Point 1, authorization uses RPC is_admin only, deny by default,
  no table read, no metadata trust: PASS
- Point 1, function-not-found gives a clean denial, no crash, no
  fallback to the old probe: PASS
- Point 1, expired sessions and network failures show a retry state
  and never grant access on an error: PASS
- Point 1, is_admin migration prepared for separate approval, not
  applied: PASS
- Point 2, an unrelated edit leaves last_checked unchanged: PASS
- Point 2, a re-verification with a source advances the date and
  records the source: PASS
- Point 2, a re-verification without a source is refused: PASS
- Point 2, a future date is refused: PASS
- Point 2, an invalid date is refused: PASS
- Point 2, existing verification history is preserved: PASS
- Point 3, catalog updates and history records are atomic: PASS
- Point 3, a failed catalog update creates no history: PASS
- Point 3, a failed history write aborts the transaction: PASS
- Point 3, unchanged values create no history entry: PASS
- Point 3, old and new values are accurately recorded: PASS
- Point 3, an idempotent re-apply creates no duplicate history: PASS
- Point 3, existing historical records remain intact: PASS
- Point 3, the migration and its rollback are prepared, not applied: PASS
- Point 4, website and logo_url are editable with URL validation: PASS
- Point 4, the save patch includes only changed fields: PASS
- Point 4, the slug-uniqueness check runs before any insert and is
  case-insensitive: PASS
- Point 4, approval does not create the tool or mark it published: PASS
- Point 4, a submission is marked published only after the tool is
  confirmed to exist: PASS
- Point 4, a failed save keeps the form state and allows retry: PASS
- Point 4, destructive actions have confirmation: PASS
- Point 5, a duplicate email returns the same generic success: PASS
- Point 5, empty or invalid names and URLs are rejected: PASS
- Point 5, the client does not send created_at, status, or reason: PASS
- Point 5, the database sets created_at by default and the RLS WITH
  CHECK enforces pending and no reason: PASS
- Point 5, a public insert cannot set approved or a reason: PASS
- Point 5, length limits are enforced on the client and in the
  prepared migration: PASS
- Point 5, client-side honeypot, minimum time-to-submit, and submit
  throttle are implemented: PASS
- Point 5, the server endpoint is designed, not built: PASS (design only)
- Point 5, CSV formula injection is sanitized: PASS
- Point 6, field-level approvals (an updates entry authorizes only
  the fields it documents): PASS
- Point 6, crash recovery restores both files from the pre-sync
  backup: PASS
- Point 6, a lock is replaced only when its pid is dead; the 10-minute
  age rule is removed: PASS
- Point 6, an unauthorized factual change fails the sync: PASS
- Point 6, the catalog and historical records are preserved: PASS
- Point 7, the dashboard was tested in a real browser at 390, 768,
  and 1440 pixels with fixture data: PASS
- Point 7, the Tools section at 390px has no horizontal page overflow:
  FAIL (116px overflow, pre-existing Task 05 defect, fix not applied)
- Point 7, a live Supabase Auth sign-in was tested in the browser:
  BLOCKED (mocked only; the real sign-in was verified in Task 04)
- Point 8, all regression suites pass sequentially (244 of 244): PASS
- Point 8, the backup engine remains functional: PASS
- Point 8, the backup schedules are unchanged: PASS
- Point 8, backup_reader retains read-only access: PASS
- Point 8, the catalog files are unchanged: PASS
- Point 8, every prepared migration has a tested rollback: PASS
- Point 9, no production migration, no live trigger, no production
  catalog change, no RLS or grant change, no GitHub push, no Vercel
  deployment, no production build, no paid service, no real email,
  no artifact import, no redesign, no new public feature, the backup
  schedules untouched, Task 07 not started: PASS

## 14. Evidence locations

All under ~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task05b-2026-12-04/
unless noted.

- dashboard-05b-implementation-notes.md (points 1, 2, 4, CSV)
- admin-dashboard-05b-test-output.txt (107 tests)
- task05b-point3-notes.md, 02-price-history-trigger-final.sql,
  02-price-history-trigger-rollback.sql, test-final-trigger.sh,
  test-final-trigger-output.txt, defect-reproduction-original-trigger.txt,
  baseline-price-changes.csv, baseline-price-changes-md5.txt (point 3)
- task05b-point5-notes.md, 03-public-form-validation.sql,
  03-public-form-validation-rollback.sql, run-isolated-pg-test.sh,
  isolated-pg-test.log, public-forms-test-output.txt,
  server-endpoint-design.md (point 5)
- sync-05b-implementation-notes.md, sync-05b-test-output.txt (point 6)
- 01-is-admin-function.sql, 01-is-admin-function-rollback.sql,
  04-submission-published-columns.sql,
  04-submission-published-columns-rollback.sql,
  run-isolated-pg-test-05b-migrations.sh,
  isolated-pg-test-05b-migrations.log,
  migrations-05b-implementation-notes.md (points 1 and 4 migrations)
- browser-05b-implementation-notes.md, browser-05b-test-results.json,
  browser-admin-05b-test.mjs, admin-1440-login.png,
  admin-1440-dashboard.png, admin-1440-tools.png,
  admin-1440-tool-edit.png, admin-1440-add-tool.png,
  admin-1440-submissions.png, admin-1440-newsletter.png,
  admin-1440-settings.png, admin-1440-denied.png,
  admin-1440-not-enabled.png, admin-390-dashboard.png,
  admin-390-tools.png, admin-768-dashboard.png, admin-768-tools.png
  (point 7)
- scripts/browser-admin-05b-test.mjs in the site (the browser test)

## 15. Restrictions honored (point 9)

No production database migration was applied. The price-history trigger
was not activated live. No production catalog change was made. No RLS
policy or grant was changed in production. Nothing was pushed to
GitHub. Nothing was deployed to Vercel. No production build was run.
No new paid service was used. No real email was sent. No unpublished
artifact tool was imported. No redesign or new public-facing feature
was made. The backup schedules were not modified or deactivated. Task
07 was not started. No password, API key, or encryption key value was
printed, logged, or returned. No em dash appears in any file written
or modified in this task. No admin UID appears in any report, notes
file, or screenshot.

## 16. Task 05B Final Corrections (4 December 2026)

The 244 regression tests and the local Task 05B implementation were
accepted. This section resolves the remaining issues before closing
Task 05B. Nothing here was deployed, pushed to GitHub, applied to
production, or run as a production build. All migrations in this
section are PREPARED ONLY and need separate approval. The user
confirmed "Not yet, leave them prepared" for the four original
migrations; that decision stands, and the new migrations below are
likewise prepared only.

Evidence dir for the corrections:
~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task05b-corrections-2026-12-04/
(point1/, point2-3/, point4/, point5/, release-sequence.md,
run-final-verification.sh, run-browser-verification.sh,
restore-tooling.sh, restore-tooling-output.txt,
final-verification-output.txt, browser-final-verification-output.txt).
The four original migrations stay in the task05b-2026-12-04 evidence
dir unless a correction supersedes one (see 16.8).

Verdict for the corrections: all seven points PASS, 0 FAIL, 0 BLOCKED
except the live-deploy checks noted as BLOCKED in 16.5 and 16.10.
Full regression total after the corrections: 493 tests, 493 pass,
0 fail (see 16.7).

### 16.1 Point 1: mobile overflow: PASS

The Task 05B report was wrong about the root cause. `.admin-main
{ flex: 1; min-width: 0; }` is present at line 103 of app/globals.css,
in HEAD 21073ef and in the working tree, and the browser computes
min-width: 0px. It was never missing.

Real cause, measured in Chrome 158 at 390px (viewport 390, main
content box 342 after 24px padding each side): at max-width 720px the
media query sets .admin-shell to flex-direction: column while the base
rule keeps align-items: flex-start. In column direction the cross axis
is horizontal, and with align-items: flex-start a flex item does NOT
stretch; its cross size is its max-content size. min-width: 0 only
removes the automatic minimum-size floor, it does not cap max-content
width. .admin-main computed width 482.438px (offsetWidth 482). The
sole driver is .admin-table-wrap holding the tools table (natural
width 482px, widest cell 106px). Hiding the wrap drops .admin-main to
342 and page overflow to 0; hiding the banner, H1, search row, or
muted text changes nothing (overflow stays 116). Live trials proved
min-width: 0 on the wrap does nothing (overflow stays 116), while
capping .admin-main fixes it. Measurements are in
point1/probe-390-measurements.json and probe-driver-390.json.

Fixes applied (only file changed: app/globals.css):
1. Inside the existing @media (max-width: 720px) block, added one
   declaration (the existing min-width: 0 untouched): .admin-main
   { max-width: 100%; } with a short comment explaining why. The
   table stays 482px inside the capped wrap and scrolls there.
2. A second, separate overflow surfaced while verifying 320px: 21px
   on every section from the site-wide footer .share-row
   (flex-wrap: nowrap, nowrap label plus four 36px circle links, about
   306px wide in a 272px footer content box; last link reached x=341).
   Hiding the footer removed it; hiding the header did not. Changed
   one word on line 20: flex-wrap: nowrap to flex-wrap: wrap. A live
   trial proved it first (overflow 21 to 0 at 320px; the row wraps to
   two lines). At widths where the row fits it stays on one line.
   Note: .share-row is a global class, also used on tool pages; the
   change only affects widths where the row does not fit.

Browser results: extended suite scripts/browser-admin-05b-point1-test.mjs
(the full 05B suite plus 320px coverage, a 1440px Tools overflow check,
and an all-section sweep at each narrow width; dev server port 3107,
Supabase fully mocked, fixture data only). Final run: 36 PASS, 0 FAIL,
0 BLOCKED. All 26 original checks still pass; the mock recorded 0
writes. Overflow at every width is 0px:
- 1440px: Tools overflow 0, .admin-main 788, wrap 788/788 (table fits).
- 390px: Dashboard 0, Tools 0, wrap 342/482, table 482, wrap right
  edge 366 of 390, overflow-x auto; all 5 other sections 0. (Was 116
  before the fix.)
- 768px: Dashboard 0, Tools 0, wrap 476/482, table 482, wrap right
  edge 744 of 768; all 5 other sections 0.
- 320px: Dashboard 0, Tools 0, wrap 272/482, table 482, wrap right
  edge 296 of 320; all 5 other sections 0.
Screenshots: 16 PNG files in point1/ (one per viewport plus the key
flows), fixture data with fake emails only. Full results in
point1/browser-05b-point1-test-results.json. Summary in
point1/point1-summary.md.

Acceptance checks, point 1:
- Root cause found by measurement, report guess disproved: PASS
- .admin-main keeps min-width: 0: PASS
- Table scrolls inside its container, no page overflow, at 320px: PASS
- Same at 390px: PASS
- Same at 768px: PASS
- Same at 1440px: PASS
- Full suite passes including the previously failing 390px check: PASS

### 16.2 Point 2: transactional price history: PASS

saveToolFacts (lib/admin-utils.js) no longer inserts into
price_changes at all: the insert block, the historyError path, and the
historyWritten and historyError return fields are removed. It makes
exactly one write (the tools update) and returns {saved, patch,
changes, reverify}. A trigger failure aborts the whole transaction, so
the tool update fails too, and the save reports that as a plain save
failure (saved: false, "Save failed: ..."), never a partial success,
and never claims history was written when it was not.
buildHistoryText was REMOVED, not repurposed (recorded decision). Once
the trigger owns history text the dashboard has no use for building
it; diffFactFields stays to decide what changed and to name the
changed fields in the confirmation message. The trigger cannot add the
"(source: ...)" suffix, because the source is a dashboard form field,
not a tools column, so trigger-written rows carry no source suffix;
deliberate and documented. Dashboard ToolDetail now reloads the
history list after any save that changed facts (to show the
trigger-written row) and its note says the update and history entry
are one transaction written by the trigger.

Exactly-one guarantee (server-side dedupe in the database, not deploy
ordering alone), in the new v2 migration
(point2-3/02-price-history-trigger-v2.sql, which SUPERSEDES
02-price-history-trigger-final.sql v1; v1 is kept for the record and
must not be applied after v2):
1. A unique index, price_changes_one_change_per_day_idx, on
   (tool_slug, change_date, md5(normalised change_text)), where
   normalised text strips a trailing " (source: ...)" suffix. The old
   client writes the same text as the trigger plus that suffix when a
   source was supplied, so the normalised md5 is identical and the
   second insert is rejected with 23505 instead of duplicating. md5 is
   used because a btree on raw change_text can exceed the index row
   size limit for very long texts.
2. The trigger checks for an identical row before inserting and inserts
   with ON CONFLICT DO NOTHING on that index, so a concurrent duplicate
   never aborts the tool update.
Rejected alternatives (documented in point2-release-sequence.md):
deploy ordering alone, a version marker or feature flag, a maintenance
window alone, a plain trigger-side NOT EXISTS guard alone. The release
sequence is point2-3/point2-release-sequence.md: preconditions,
read-only duplicate check, test-apply in a transaction then rollback,
apply v2, deploy code with a maintenance window, post-deploy
verification, close, and the rollback step (roll back both halves
together: migration rollback AND restore the old dashboard code).
Known accepted limitation: an identical change repeated on the same
day after a reversal (A to B, B to A, A to B again, all on one day) is
logged only the first time; genuinely different same-day changes are
unaffected.

Isolated integration test (point2-3/test-point2-3-integration.sh,
fixture from the Task 04 schema plus the master seed, baseline
494/12/0/0/2, sequences 14/13/18): 77 PASS, 0 FAIL. Covered: the
old-client duplicate with no source rejected, count stays 1; the
old-client duplicate with a source suffix rejected, count stays 1;
repeated identical update logs nothing; a different same-day change
does log a second row; the reversal-repeat suppression reproduced as
expected (tool value still updates); a failed catalog update creates
no history; a failed history write rolls back the tool update; the 12
pre-existing history rows byte-identical; rollback, rollback twice,
and re-apply after rollback. The trigger is NOT applied to production.

Acceptance checks, point 2:
- Exactly one history record per applicable change: PASS
- No duplicates (old-client insert, repeated request): PASS
- No missing history: PASS
- Migration, dashboard integration, and rollback tested together: PASS
- Rollback restores pre-trigger behavior: PASS
- Trigger not applied to production: PASS

### 16.3 Point 3: publication status: PASS

markSubmissionPublished (lib/admin-utils.js) no longer marks
published on Supabase existence alone. It now requires the tool to
exist in Supabase AND checkPublishedInLiveCatalog to find the slug's
review URL in the live sitemap at https://theaifact.com/sitemap.xml
(verified live 4 Dec 2026: it lists
https://theaifact.com/<slug>-review/ for each published tool). The
check compares against the LIVE deployed catalog, never the local
artifact catalog (494 live tools vs 612 in the artifact). Recorded
evidence string, for example "Live sitemap
https://theaifact.com/sitemap.xml lists
https://theaifact.com/chatgpt-review/ (checked 2026-12-04)."
States: Published (with evidence), Pending Publication (slug absent
from the live catalog, sets nothing), Publication Unknown (live check
failed or unreachable, sets nothing). Exact slug match only
(chatgpt-plus-review does not prove chatgpt; /alternatives/<slug>/
URLs do not count). Helpers are testable by injecting sitemapText,
fetchImpl, or a liveCatalogCheck function; no hardcoded live site in
unit tests. Dashboard SubmissionsSection shows all three states with
a per-submission result line and the stored evidence.
Limitations: the evidence reflects the last verified deployment, not
a real-time guarantee; the live sitemap fetch may be cached by the CDN,
so a very fresh deploy may not be visible yet; a failed fetch proves
nothing.

New migration 04b (point2-3/04b-submission-published-evidence.sql,
PREPARED ONLY): adds published_evidence (text) and CHECK
submissions_published_evidence_needs_slug (evidence only when a
published slug is set). It must be applied AFTER 04. Its rollback
(point2-3/04b-submission-published-evidence-rollback.sql) removes
only the evidence column and its constraint; the 04 columns stay and
rows survive. Tested in the 77-check integration run (see 16.2). The
old 04 migration file itself was not changed. Until 04 and 04b are
applied, Mark published fails live with a missing-column error and
nothing is marked published.

Acceptance checks, point 3:
- Published only with live-catalog deployment evidence: PASS
- Absent slug stays Pending Publication: PASS
- Unreachable live catalog stays Publication Unknown: PASS
- Never marks published on Supabase existence alone: PASS
- Never marks published when the live check fails: PASS

### 16.4 Point 4: sync recovery and approval protection: PASS

(a) Lock before journal. main() in scripts/sync-from-supabase.mjs now
acquires the lock first, then runs checkJournal inside try/finally,
so the lock is released on every exit path including a recovery
failure. A second process sees the live lock and refuses instead of
recovering files while the first process is still active.
(b) Dry-run never writes. Dry-run takes no lock and runs no journal
check (both would be writes). It only reads, fetches, validates, and
reports. Proven by test 17b: dry-run executed with an incomplete
journal entry present and a lock held by another live process; the
whole fixture tree (including dotfiles) was snapshotted before and
after (path, mtime, size, md5) and is identical, the journal entry and
the other process's lock survive untouched, and no recovery is
reported.
(c) Exact-match approvals. allowUnexplainedFactChanges entries must
now be objects with slug, field, previous, and proposed, all four
matching the actual change (deep equality; a missing key counts as
null). The "slug:field" and "slug:*" string forms are REMOVED, not
deprecated: normalizeApprovals drops string entries, so a legacy entry
authorizes nothing. The updates-entry path is exact too:
parseHistoryChange in validate.mjs parses "<Label> changed from
"<old>" to "<new>"" (the format buildHistoryText and the trigger both
produce, values always JSON-quoted strings, null or empty as
"(empty)", with an optional " (source: ...)" suffix) and compares both
values exactly against the local and fetched values. A label-only
match or a wrong value authorizes nothing. FIELD_LABEL_PHRASES gained
website ("Website") and logoUrl ("Logo URL"), the two remaining labels
buildHistoryText can emit; all other fields still need explicit
approval. The dry-run report shows the match basis per field, for
example "paidNum via approval: exact match (previous 99, proposed
999.99)".
Example approval entry: { "slug": "chatgpt", "field": "paidNum",
"previous": 20, "proposed": 999.99 }. Full format and label list are
documented in the _readme of data/sync-approvals.json (arrays still
empty).

Tests: node --test scripts/sync.test.mjs, 54 tests, 54 pass, 0 fail
(43 before the corrections plus 11 new: 8i-8n exact-match approvals,
15g simultaneous syncs, 16g-16i lock-before-journal and interrupted
processes, 17b dry-run zero-write proof). One failure during the work
was fixed in fixtures, not code: the shared rowsWithDocumentedChange
helper and tests 8b/8c used the old loose history text (no previous
value), which correctly fails under the new parser; they were updated
to the real dashboard format with exact values.
Section 7 of this report and docs/PHASE-1-TASK-03-SYNC-PROTECTION.md
sections 5, 7, 9, and 11 were updated in place to the new behavior.
Implementation notes and test output: point4/.

Acceptance checks, point 4:
- Lock acquired before journal inspection or recovery: PASS
- Second process cannot recover while the first is active: PASS
- Dry-run never modifies catalog files: PASS
- Approvals match exact slug, field, previous, and proposed value: PASS
- Mismatched approvals fail the sync: PASS
- Simultaneous sync attempts, active journals, interrupted processes
  tested: PASS
- Catalog and historical records preserved: PASS

### 16.5 Point 5: public form security (Edge Functions): PASS

Two Edge Functions implemented per server-endpoint-design.md (the
design doc carries an implementation addendum with 9 corrections,
including atomic counting via the SECURITY DEFINER RPC, a scope column
on the rate-limit table, a new source limit of 100 characters, an
optional FORM_RATE_LIMIT_SALT, missing rendered_at treated as bot, a
verify_jwt = false requirement, a fetch-based adapter with no
supabase-js dependency, and PORT env honored only for local testing):
- supabase/functions/newsletter-signup/index.ts
- supabase/functions/submit-tool/index.ts
- supabase/functions/_shared/public-forms-server.ts (validation,
  honeypot, timing, rate limits, responses, SHA-256 hashing)
- supabase/functions/_shared/supabase-adapter.ts (fetch-based
  PostgREST/RPC adapter, no supabase-js dependency)
- supabase/functions/README.md (deploy and verify instructions, and
  the client-switch order)
- supabase/config.toml (project ref, verify_jwt = false for both)
- deno.lock (repo root, pins the test-only std assert import)
No existing file was modified for this point. Nothing is deployed.

Behavior: server-side validation with the same rules as the client
(name 100, email 254, URL 2048, category 100, notes 2000, source 100);
a duplicate email returns the identical generic 200 { ok: true } as a
new signup; rate limits are newsletter 5 signups per IP per hour and
3 signups for the same email per day (limit hit returns generic
success), submissions 10 per IP per hour (limit hit returns 429 with
"Please try again later"); honeypot non-empty and rendered_at missing,
unparseable, or under 3 seconds old return generic success with no
insert and no log; user-supplied created_at, status, and reason are
stripped, never stored; responses are exactly per the design (200,
400, 429, 500 generic, never database error text). The functions
insert with the server-side service_role credential held as Edge
Function secrets (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, set in
the dashboard at deploy time), the design doc's recommended approach;
for local testing the database client is injectable, so tests run
against the isolated fixture without any real credential.

Prepared migration 05
(point5/05-restrict-public-inserts-to-edge-functions.sql, PREPARED
ONLY): creates public.form_rate_limits (hashed IP and hashed email,
endpoint, scope, window start, count) and SECURITY DEFINER
public.check_form_rate_limit (atomic increment, deletes rows older
than 24 hours, EXECUTE only to service_role); drops both public INSERT
policies; revokes INSERT from anon on both tables. Admin-all policies
and authenticated grants are untouched. Its rollback
(point5/05-restrict-public-inserts-to-edge-functions-rollback.sql)
restores the two public INSERT policies and the anon INSERT grants and
drops the rate-limit function and table. Dependency, stated in the
migration header and the README: apply migration 05 only after (1) the
functions are deployed with secrets, (2) they are verified end to
end, and (3) both forms are switched to call the endpoints and the
switch is verified. Applying it earlier breaks both forms. If the
functions ever used the anon key instead of the server-side credential,
migration 05 must not be applied at all.

Tests: Deno unit tests
(supabase/functions/_shared/public-forms-server.test.ts), 21 passed,
0 failed. Isolated end-to-end test
(point5/run-isolated-point5-test.sh, throwaway PostgreSQL 17.12
fixture, Task 04 schema plus master seed, baseline 494/12/0/0/2,
sequences 14/13/18, real entry files over HTTP against a mock PostgREST
backed by psql), 92 checks, 92 PASS, 0 FAIL. Every case passed: valid
signup; duplicate email (identical generic success, one row); invalid
email; over-length per field with at-limit passing and one-over
failing; user-supplied created_at/status/reason stripped with database
defaults applied; IP limit and email limit; honeypot (generic success,
nothing inserted, payload absent from logs); too-fast, missing, and
unparseable rendered_at; the exactly-3000ms boundary accepted; valid
submission; direct anon insert denied after migration 05 while the
function path still inserts; rollback (public path restored); rollback
twice; migration re-apply after rollback. Final counts: newsletter 8,
submissions 13, tools 494, price_changes 12. deno check passes on all
four TypeScript files.
Honeypot and CAPTCHA limits are documented in the README and the
notes: a honeypot only catches bots that fill every field; it stops
neither a bot that leaves it empty, a human spam farm, nor a script
that waits a real 3 seconds. Neither the honeypot nor the time-to-submit
check proves the caller is human. A CAPTCHA (Turnstile or hCaptcha)
would add that proof at the cost of a third-party service and slight
user friction. No CAPTCHA added, no paid service used; it remains a
follow-up with its own approval.

Acceptance checks, point 5:
- Two Edge Functions implemented per the design: PASS
- Server-side validation, same rules as the client: PASS
- Duplicate email returns identical generic success: PASS
- Rate limits enforced server-side: PASS
- Honeypot and 3-second time-to-submit enforced server-side: PASS
- Privileged fields stripped, never stored: PASS
- Responses exactly per design: PASS
- Prepared migration revoking the public INSERT path, with tested
  rollback: PASS
- Deno unit tests 21/21 and isolated end-to-end 92/92: PASS
- Live deploy and live Supabase check: BLOCKED (out of scope; functions
  not deployed, forms not switched)

### 16.6 Point 6: release preparation: PASS

The dependency-aware deployment and rollback sequence is
release-sequence.md in the corrections evidence dir. It covers all six
migrations (01, 02 v2, 03, 04, 04b, 05) and the code changes, in
deployment order with dependencies, verification checks, and rollback
steps. Order: Phase 0 preconditions (validated backup, fingerprints,
schedules, live baseline); Phase 1 migration 01 (is_admin) and verify
the RPC; Phase 2 migration 02 v2 (duplicate check, test-apply then
rollback, apply, verify); Phase 3 deploy the site code (dashboard
corrections, sync hardening, CSS fix) with a maintenance window and
post-deploy verification; Phase 4 migration 03 (pre-checks first);
Phase 5 migrations 04 then 04b; Phase 6 Edge Functions deploy with
secrets and end-to-end verification; Phase 7 the form-switch code
change (NOT YET WRITTEN; it must be written, tested, and deployed
before Phase 8); Phase 8 migration 05 (LAST, only after the functions
are verified and the forms are switched); Phase 9 close-out
verification. The sequence protects the backup_reader permissions
(verified after each migration: SELECT only on all five tables and
SELECT only on all three sequences), the catalog (fingerprints
unchanged), the historical records (price_changes and updates arrays
untouched; the v2 duplicate check may delete duplicate rows if any
exist, expected 0, and the count is recorded), and the scheduled
backups (the three crons stay enabled and unchanged, verified before
and after). Policy count note: 12 policies before the release, 10
after Phase 8, because migration 05 drops the two public INSERT
policies and only those. Rollback is in reverse order; the trigger and
the dashboard code are a pair and roll back together; migration 01
rolls back only after the old dashboard code is restored, or the admin
is locked out.

Acceptance checks, point 6:
- All four prepared migrations reviewed: PASS
- Additional migrations reviewed (v2, 04b, 05): PASS
- Dependency-aware deployment and rollback sequence prepared: PASS
- is_admin available before the dashboard deploy: PASS
- backup_reader permissions, catalog, historical records, and scheduled
  backups protected in the sequence: PASS
- Sequence not executed against production: PASS

### 16.7 Point 7: final verification: PASS

All suites were re-run sequentially (never in parallel) by the
coordinator after all corrections, on the restored environment. Total:
493 tests, 493 pass, 0 fail.

- backup: 19 pass, 0 fail
- backup-06b: 17 pass, 0 fail
- backup-06c: 10 pass, 0 fail
- backup-pgdump: 19 pass, 0 fail
- sync: 54 pass, 0 fail
- admin-dashboard: 119 pass, 0 fail
- public-forms: 29 pass, 0 fail
- Deno Edge Functions unit tests: 21 pass, 0 fail
- Point 2 and 3 isolated integration: 77 pass, 0 fail
- Point 5 isolated end-to-end: 92 pass, 0 fail
- Browser (point 1 suite): 36 pass, 0 fail

Confirmations:
- All browser checks pass (36 of 36, at 320, 390, 768, and 1440px).
- Catalog files remain unchanged (tools.json
  c1ecc4069158ab81a62aa1387ad921c9, meta.json
  35296c9556832d54efe3797ccf2d03a1; .env.local unchanged, 600, 119
  bytes, md5 4d560a4d43d1e02965f5d1ef1dea4e45).
- No duplicate history is generated (point 2 integration test, 77
  checks, including the old-client duplicate and repeated-request
  cases).
- Publication status is evidence-based (point 3 tests, including
  present, absent, and unreachable live catalog cases).
- Concurrent synchronization is safe (point 4 tests, including two
  simultaneous syncs, a live lock with a journal entry, and a SIGKILL
  mid-run).
- Public form protection cannot be bypassed in the test environment
  (point 5 isolated test: a direct anon insert is denied after
  migration 05 while the function path still inserts; the rollback
  restores the public path).
- Backup tooling remains available following VM replacement: the VM
  was replaced twice during this corrections work. The documented
  restore procedures were re-run (restore-client.sh,
  restore-pg-server.sh, and the Chrome .deb download): pg_dump, psql,
  and pg_restore are 17.12; the PostgreSQL 17 server binaries are
  present at /home/pgtest/pgserver; Google Chrome is 158.0.8127.107;
  Deno 2.9.8 survives in the home directory. The backup-pgdump suite
  (19 of 19) confirms the backup engine still works on the restored
  environment.
- The three backup schedules are unchanged and enabled
  (theaifact-daily-backup daily 04:00, theaifact-daily-backup-check
  daily 05:00, theaifact-weekly-drive-upload weekly Sunday 09:00,
  Asia/Dhaka), verified from the scheduler list.
- /tmp is clean after the runs (33 percent used, 0 leaked bkp-* dirs).

Two incidents during the final verification run, both environment,
not code. First, the full run was killed by SIGTERM after about 85
minutes because the browser suite expected a dev server on port 3107
that the runner had not started, and the launched Chrome process kept
the Node process alive after the FATAL (the script sets exitCode but
never closes the browser on that path). Fixed by starting the dev
server first and adding a hard timeout to the browser run. Second, the
VM was replaced mid-verification (uptime 1 minute on re-check); the
tooling was restored with the documented procedures and the browser
suite re-run passed 36 of 36. The 10 non-browser suites had already
passed on the previous VM and the code did not change between runs.
Runner scripts are kept in the corrections evidence dir
(run-final-verification.sh, run-browser-verification.sh,
restore-tooling.sh) with their output logs.

Acceptance checks, point 7:
- All browser checks pass: PASS
- Catalog files remain unchanged: PASS
- No duplicate history is generated: PASS
- Publication status is evidence-based: PASS
- Concurrent synchronization is safe: PASS
- Public form protection cannot be bypassed in the test environment:
  PASS
- Backup tooling remains available following VM replacement: PASS
- Regression and browser suites re-run: PASS

### 16.8 Prepared migrations and rollback files (complete list)

All PREPARED ONLY. None is applied to production. Each has a rollback,
and each rollback was tested in isolation.

- 01-is-admin-function.sql and 01-is-admin-function-rollback.sql
  (task05b-2026-12-04/). Creates public.is_admin(). Rollback drops
  the function. Tested in run-isolated-pg-test-05b-migrations.sh, 18
  of 39 checks. All pass.
- 02-price-history-trigger-v2.sql and
  02-price-history-trigger-v2-rollback.sql (point2-3/). The trigger
  plus the dedupe unique index. SUPERSEDES
  02-price-history-trigger-final.sql (v1) in the task05b-2026-12-04
  dir; v1 is kept for the record and must not be applied after v2.
  Rollback drops the trigger, function, and index only; history rows
  are kept. Tested in test-point2-3-integration.sh, 77 checks, 77 pass.
- 03-public-form-validation.sql and
  03-public-form-validation-rollback.sql (task05b-2026-12-04/). Eight
  CHECK constraints. Rollback removes all 8. Tested in
  run-isolated-pg-test.sh, 37 checks, 37 pass.
- 04-submission-published-columns.sql and
  04-submission-published-columns-rollback.sql (task05b-2026-12-04/).
  Adds published_slug and published_at plus 2 CHECK constraints.
  Rollback drops the constraints and columns; rows survive. Tested in
  run-isolated-pg-test-05b-migrations.sh, 21 of 39 checks, and in the
  77-check integration run. All pass.
- 04b-submission-published-evidence.sql and
  04b-submission-published-evidence-rollback.sql (point2-3/). Adds
  published_evidence plus 1 CHECK constraint. Must be applied AFTER
  04. Rollback removes only the evidence column and its constraint.
  Tested in test-point2-3-integration.sh, 77 checks, 77 pass.
- 05-restrict-public-inserts-to-edge-functions.sql and
  05-restrict-public-inserts-to-edge-functions-rollback.sql (point5/).
  Creates form_rate_limits and check_form_rate_limit, drops the two
  public INSERT policies, revokes INSERT from anon. Rollback restores
  the two public INSERT policies and the anon INSERT grants and drops
  the rate-limit function and table. Tested in
  run-isolated-point5-test.sh, 92 checks, 92 pass.

### 16.9 Changes requiring production approval (updated)

Nothing below has been applied or deployed. The user's decision "Not
yet, leave them prepared" stands for the four original migrations;
the new migrations and the deploys below need the same separate
approval.

1. is_admin migration (01). BLOCKED on approval. Until it is applied,
   the new dashboard code shows the clean "not enabled" denial live.
   Do NOT deploy the dashboard before this migration is applied, or
   the admin will be locked out.
2. Price-history trigger migration v2 (02). BLOCKED on approval. It
   must ship in the same release as the coordinated dashboard change,
   migration first, then code deploy, per point2-release-sequence.md
   and release-sequence.md. Do not apply v1.
3. Public-form-validation migration (03). BLOCKED on approval. The
   pre-check queries in the migration header must run before applying
   to production.
4. Published-columns migration (04) plus evidence migration (04b).
   BLOCKED on approval. 04b only after 04. Until both are applied,
   Mark published fails live and no submission can be marked published.
5. Site deploy carrying the corrections (dashboard, sync hardening,
   CSS fix). BLOCKED on approval. Deploy only after 01 is applied and
   verified, and after 02 v2 is applied (see the release sequence).
6. Edge Functions deploy with secrets (newsletter-signup, submit-tool).
   BLOCKED on approval. Deploy and verify end to end before the form
   switch.
7. Form-switch code change. NOT YET WRITTEN. It must be written,
   tested, and deployed before migration 05 can be applied.
8. Insert-restriction migration (05). BLOCKED on approval, and only
   after the functions are deployed, verified, and the forms are
   switched. Applying it earlier breaks both public forms.

### 16.10 Remaining blockers

1. Live deploy and live Supabase verification of the Edge Functions.
   BLOCKED (out of scope for this task; functions not deployed, forms
   not switched).
2. Live browser sign-in and live RPC. BLOCKED (mocked only in the
   browser test; the real sign-in was verified end to end in Task 04).
   A live check after the migrations are applied is still needed
   before the dashboard is called verified live.
3. Form-switch code change not yet written (needed before migration 05).
4. All migrations and the site deploy need separate approval (see 16.9).

### 16.11 Evidence locations (corrections)

All under ~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task05b-corrections-2026-12-04/
unless noted.

- release-sequence.md (point 6, the full deployment and rollback
  sequence)
- run-final-verification.sh, final-verification-output.txt,
  run-browser-verification.sh, browser-final-verification-output.txt,
  restore-tooling.sh, restore-tooling-output.txt (point 7)
- point1/point1-summary.md, point1/browser-05b-point1-test-results.json,
  point1/probe-390-measurements.json, point1/probe-driver-390.json,
  point1/probe-320-overflow.json, 16 screenshots (point 1)
- point2-3/02-price-history-trigger-v2.sql,
  point2-3/02-price-history-trigger-v2-rollback.sql,
  point2-3/04b-submission-published-evidence.sql,
  point2-3/04b-submission-published-evidence-rollback.sql,
  point2-3/point2-release-sequence.md, point2-3/point2-3-notes.md,
  point2-3/test-point2-3-integration.sh,
  point2-3/test-point2-3-integration-output.txt (points 2 and 3)
- point4/point4-implementation-notes.md,
  point4/point4-sync-test-output.txt (point 4)
- point5/05-restrict-public-inserts-to-edge-functions.sql,
  point5/05-restrict-public-inserts-to-edge-functions-rollback.sql,
  point5/run-isolated-point5-test.sh, point5/isolated-point5-test.log,
  point5/deno-unit-test-output.txt, point5/mock-postgrest.ts,
  point5/task05b-point5-corrections-notes.md (point 5)

### 16.12 Restrictions honored (corrections)

No production database migration was applied. The price-history
trigger was not activated live. No production catalog change was made.
No RLS policy or grant was changed in production. Nothing was pushed
to GitHub. Nothing was deployed to Vercel. No production build was
run. No new paid service was used. No real email was sent. No
unpublished artifact tool was imported. No redesign or new
public-facing feature was made. The backup schedules were not modified
or deactivated. Task 07 was not started. No password, API key, or
encryption key value was printed, logged, or returned. No em dash
appears in any file written or modified in this task. No admin UID
appears in any report, notes file, or screenshot.
