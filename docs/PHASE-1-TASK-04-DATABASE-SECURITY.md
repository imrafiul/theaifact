# Phase 1, Task 04: Database Security, Grants and RLS

Date: 3 December 2026. Project: theaifact (Supabase ref grtryeptmwyxidomvzzi).
Status: PASS. Live migration applied and verified. No catalog data changed.
No deployment, no push to GitHub, no production build, no new accounts.
Report is local only, not uploaded to GitHub. No em dashes used in this file.

## 1. Summary

The Supabase database for theaifact.com had two linked problems. First, the
REST API returned Postgres error 42501 for every read, because the schema
created RLS policies but no GRANT statements, so no role could use the API
at all. Second, the policies that existed were role-only: any signed-in
user counted as an admin, and the public newsletter and submission forms
could set their own approval status and moderation reason. Both problems
are fixed by one live migration, verified by 57 simulated permission
probes, 13 live REST probes and a Task 03 dry-run sync.

Result: visitors can read the catalog and submit a newsletter signup or a
tool suggestion exactly as the public site needs. Ordinary signed-in users
have no more effective access than visitors. Only the one verified admin
account can manage data. No test row survives. The catalog is byte
identical before and after.

## 2. Previous configuration (inspected live 3 Dec 2026, 18:35-18:45)

Inspection was read-only, in the Supabase dashboard (device browser).

### 2.1 Auth

- Exactly one Auth user: rafiul12918@gmail.com, email provider, Confirmed
  2 Dec 2026 23:05, created 2 Dec 2026 23:05:27, last sign-in 3 Dec 2026
  10:35:21. (The Users page header said "Total: 10 users (estimated)";
  the pre-apply gate `SELECT count(*) FROM auth.users` returned 1, so the
  estimate was wrong and exactly one user exists. This also resolves the
  long-standing unverified item: the admin account the user created
  themself does exist and is confirmed.)
- Sign-up OFF, manual linking OFF, anonymous sign-ins OFF, confirm email
  ON. Email is the only enabled provider.

### 2.2 Tables and counts

- 5 tables, RLS enabled on all: tools 494 rows, price_changes 12,
  newsletter_subscribers 0, submissions 0, site_settings 2.
- Tools aggregates matched the Task 02B baselines exactly (494 distinct
  slugs, with_free 354, paid_num sum 16851.40, card_required true 40,
  website null 0, last_checked 139/80/206/69, comm_status na 361, no 41,
  paid 14, yes 45, yes-caveat 33).
- Constraints (verified live in Block B): exactly 7, matching
  supabase-schema.sql: tools PK (slug); price_changes PK (id) and FK
  tool_slug references tools(slug) ON DELETE SET NULL; newsletter
  subscribers PK (id) and UNIQUE (email); submissions PK (id);
  site_settings PK (key). There is no CHECK constraint on the newsletter
  email column (see section 8.2).

### 2.3 Policies before the fix: 10, all PERMISSIVE, all role {public}

- tools: 1 SELECT policy, public read.
- price_changes: 1 SELECT policy, public read.
- newsletter_subscribers: 4 policies (INSERT, SELECT, UPDATE, DELETE),
  each `auth.role() = 'authenticated'` (role-only).
- submissions: 4 policies (INSERT, SELECT, UPDATE, DELETE), each
  `auth.role() = 'authenticated'` (role-only).
- site_settings: no policies at all (RLS on, zero policies, so every
  REST access was denied).
- The two public INSERT policies had WITH CHECK (true): a public insert
  could set any column, including status = 'approved' and a reason.

### 2.4 Grants before the fix: 80 rows, none usable

- anon: REFERENCES, TRIGGER, TRUNCATE only, on every table.
- authenticated: REFERENCES, TRIGGER, TRUNCATE only, on every table.
- postgres: all 7 privileges on every table.
- service_role: REFERENCES, TRIGGER, TRUNCATE only.
- No PUBLIC table grants. No sequence usage grants (0 rows). No public
  routines or functions.
- Consequence: no role could SELECT, INSERT, UPDATE or DELETE through
  REST, so the API returned 42501 for every call. The admin dashboard
  could never have loaded data over REST either.

## 3. Issues found

1. 42501 on every REST call. Root cause: policies without grants.
   The schema had 10 CREATE POLICY statements and zero GRANT statements.
2. Role-only admin authorization. Any authenticated user satisfied
   `auth.role() = 'authenticated'`, so any signed-in user would have had
   full admin rights the moment grants were added. This was a latent
   privilege-escalation risk, not yet exploitable because no grants
   existed.
3. Public forms could approve themselves. The newsletter and submissions
   INSERT policies used WITH CHECK (true), so a crafted request could set
   status = 'approved' and a reason, bypassing moderation.
4. Excess grants. anon and authenticated held TRUNCATE, TRIGGER and
   REFERENCES on every table. TRUNCATE would let a signed-in user wipe a
   table if a policy ever allowed it.
5. site_settings had no policy. Nothing could read or write it over REST.

## 4. The fix

### 4.1 Migration files

All files live in
`~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task04-2026-12-03/`
and are also listed in section 12.

- `01-security-migration.sql`: one transaction. Revokes TRUNCATE, TRIGGER
  and REFERENCES from anon, authenticated and PUBLIC on all 5 tables.
  Drops the 8 old role-only policies and keeps the 2 public-read policies.
  Creates 7 new policies with an explicit admin UID allowlist. Grants
  least-privilege access (see 4.2). Public submissions INSERT requires
  status = 'pending' AND reason IS NULL. Public newsletter INSERT requires
  a non-empty email.
- `02-rollback-to-role-only.sql`: restores the exact before-state (the 10
  original policies verbatim plus the old grants). See section 9.
- `03-verify-rls-simulation.sql`: 57 probes in three blocks (A anon 20,
  B ordinary authenticated 16, C admin 21), each block inside
  BEGIN ... ROLLBACK. See section 7.
- `04-rest-probes.sh`: 13 curl probes against the live REST API using
  only the publishable anon key. Corrected twice during live verification
  (see section 8.3 and 8.4).
- `implementation-notes.md`: coordinator notes, including residual issues.
- `supabase-schema-task04.sql`: updated canonical schema (the before-file
  `supabase-schema.sql` is untouched and byte-identical).

### 4.2 Permission matrix

Table grants, before and after. "R" is the RLS policy gate; a grant alone
never grants access, and a policy alone never grants access. Both must
allow it.

| Table | Role | Before | After |
|---|---|---|---|
| tools | anon | REFERENCES, TRIGGER, TRUNCATE | SELECT |
| tools | authenticated | REFERENCES, TRIGGER, TRUNCATE | SELECT, INSERT, UPDATE, DELETE (RLS: admin only for writes) |
| price_changes | anon | REFERENCES, TRIGGER, TRUNCATE | SELECT |
| price_changes | authenticated | REFERENCES, TRIGGER, TRUNCATE | SELECT, INSERT, UPDATE, DELETE (RLS: admin only for writes) |
| newsletter_subscribers | anon | REFERENCES, TRIGGER, TRUNCATE | INSERT (RLS: valid email only) |
| newsletter_subscribers | authenticated | REFERENCES, TRIGGER, TRUNCATE | SELECT, INSERT, UPDATE, DELETE (RLS: admin only for reads and writes; public insert path also open) |
| submissions | anon | REFERENCES, TRIGGER, TRUNCATE | INSERT (RLS: pending only, no reason) |
| submissions | authenticated | REFERENCES, TRIGGER, TRUNCATE | SELECT, INSERT, UPDATE, DELETE (RLS: admin only for reads and writes; public insert path also open) |
| site_settings | anon | REFERENCES, TRIGGER, TRUNCATE | none |
| site_settings | authenticated | REFERENCES, TRIGGER, TRUNCATE | SELECT, INSERT, UPDATE, DELETE (RLS: admin only) |

Sequence grants after: USAGE and SELECT on all existing sequences, to anon
and authenticated (needed so the public inserts can take their serial id).
No TRUNCATE, TRIGGER or REFERENCES grant remains for anon or authenticated
on any table. No PUBLIC grant exists. No GRANT ALL was used anywhere.
Postgres keeps all privileges; service_role is unchanged and is not used
by the app.

Target model achieved: tools and price_changes are SELECT-only public with
admin CRUD; newsletter_subscribers and submissions are restricted INSERT
only for the public with admin management; site_settings has no public
access with admin management. An ordinary authenticated user has no more
effective access than a public visitor.

### 4.3 Updated RLS policies: 9, all PERMISSIVE, all role {public}

- tools: public read (kept); admin write (new).
- price_changes: public read (kept); admin write (new).
- newsletter_subscribers: admin all (new); public insert (new, requires
  non-empty email).
- submissions: admin all (new); public insert (new, requires
  status = 'pending' AND reason IS NULL).
- site_settings: admin all (new).

### 4.4 Admin authorization method

Explicit UID allowlist. Each admin policy compares `auth.uid()` directly
against the verified admin user id (the single Auth user,
rafiul12918@gmail.com). No new functions were created, and no editable
user metadata is trusted. The UID appears in the SQL files and internal
notes only; it is not printed in user-facing messages.

### 4.5 Signup configuration

Unchanged and verified: sign-up OFF, manual linking OFF, anonymous
sign-ins OFF, confirm email ON, Email the only provider. No new public
account was created at any point in this task, and no registration was
enabled to test.

## 5. Local testing (before any live change)

The coordinator built and tested the migration against a local Postgres
(pglite) before it touched the live database. The parent re-ran the
harness independently (after clearing the test databases first, because
CREATE ROLE fails on an existing database) and confirmed the same result.

- 24 checks, ALL PASS: migration applies cleanly, rollback restores the
  before-state exactly, the canonical schema file produces the same
  post-migration state, and the catalog fingerprints are unchanged.
- 57 of 57 RLS simulation probes PASS locally (the same probe set as
  section 7).

## 6. Live application

Applied 3 Dec 2026, 18:55-19:01, in the Supabase SQL Editor (device
browser, signed in as imrafiul).

Pre-apply gates, all PASSED: `SELECT count(*) FROM auth.users` = 1;
counts tools 494, price_changes 12, newsletter_subscribers 0,
submissions 0, site_settings 2. A pre-change snapshot was saved first
(schema-before-task04.sql, tools.json and meta.json copies) in the task04
backup directory.

The migration SQL was pasted verbatim and run as one transaction.
Supabase showed a "Potential issue detected" confirmation dialog (it flags
DROP POLICY and REVOKE); it was confirmed. Result: "Success. No rows
returned", no error.

Post-apply verification, all PASSED: exactly 9 policies (the expected new
set); 24 table-grant rows matching the least-privilege model; 0 PUBLIC
table grants; no REFERENCES, TRIGGER or TRUNCATE rows for anon or
authenticated; counts unchanged at 494/12/0/0/2. No user was created, no
catalog data was changed.

## 7. Live verification

Every probe ran live against the production database. Simulation blocks ran
in the SQL Editor with SET LOCAL ROLE and request.jwt.claims inside
BEGIN ... ROLLBACK, so no test row survived. The Results pane does not
display RAISE NOTICE output, so the probe logic was re-run with notice
strings collected into a temporary table inside the same transaction and
read back as rows. REST probes ran from the terminal with curl and the
publishable anon key only.

### 7.1 Block A: anonymous visitor, 20 probes, 20 PASS, 0 FAIL

Ran 19:02-19:06. The visitor reads the catalog (A1 tools 494 rows, A2
price_changes 12 rows) and is denied everything else.

| Probe | Test | Result |
|---|---|---|
| A1 | anon tools SELECT | PASS (494 rows) |
| A2 | anon price_changes SELECT | PASS (12 rows) |
| A3 | anon newsletter_subscribers SELECT | PASS (denied 42501) |
| A4 | anon submissions SELECT | PASS (denied 42501) |
| A5 | anon site_settings SELECT | PASS (denied 42501) |
| A6 | anon tools INSERT | PASS (denied 42501) |
| A7 | anon tools UPDATE | PASS (denied 42501) |
| A8 | anon tools DELETE | PASS (denied 42501) |
| A9 | anon newsletter INSERT, valid email | PASS |
| A10 | anon newsletter INSERT, empty email | PASS (denied; mechanism corrected in 8.2) |
| A11 | anon submissions INSERT, status approved | PASS (denied 42501) |
| A12 | anon submissions INSERT, status omitted | PASS |
| A13 | anon submissions INSERT, with reason | PASS (denied 42501) |
| A14 | anon site_settings INSERT | PASS (denied 42501) |
| A15 | anon price_changes DELETE | PASS (denied 42501) |
| A16 | anon price_changes INSERT | PASS (denied 42501) |
| A17 | anon newsletter UPDATE | PASS (denied 42501) |
| A18 | anon newsletter DELETE | PASS (denied 42501) |
| A19 | anon submissions UPDATE | PASS (denied 42501) |
| A20 | anon submissions DELETE | PASS (denied 42501; see 8.1) |

Note on A20: the probe printed FAIL in the run because the pasted script
carried a transcription typo (both branches printed the FAIL text). The
file 03-verify-rls-simulation.sql is correct. The real behaviour was
verified directly afterwards (anon DELETE on submissions fails with 42501
permission denied), so A20 is PASS by direct verification. See 8.1.

### 7.2 Block B: ordinary authenticated user (not admin), 16 probes, 16 PASS, 0 FAIL

Ran 19:07-19:13. The ordinary user reads the catalog exactly like a
visitor, cannot write to it, cannot see private rows even when they exist,
and cannot approve a submission.

| Probe | Test | Result |
|---|---|---|
| B1 | ordinary tools SELECT | PASS (494 rows) |
| B2 | ordinary price_changes SELECT | PASS (12 rows) |
| B3 | ordinary newsletter SELECT | PASS (0 rows visible though 1 exists) |
| B4 | ordinary submissions SELECT | PASS (0 rows visible though 1 exists) |
| B5 | ordinary site_settings SELECT | PASS (0 rows visible though 2 exist) |
| B6 | ordinary tools INSERT | PASS (denied 42501) |
| B7 | ordinary site_settings INSERT | PASS (denied 42501) |
| B8 | ordinary newsletter INSERT, valid | PASS |
| B9 | ordinary submissions INSERT, pending | PASS |
| B10 | ordinary tools UPDATE | PASS (0 rows affected) |
| B11 | ordinary tools DELETE | PASS (0 rows affected) |
| B12 | ordinary submissions UPDATE | PASS (0 rows affected) |
| B13 | ordinary submissions DELETE | PASS (0 rows affected) |
| B14 | ordinary newsletter DELETE | PASS (0 rows affected) |
| B15 | ordinary tools TRUNCATE | PASS (denied 42501) |
| B16 | ordinary submissions INSERT, status approved | PASS (denied 42501) |

### 7.3 Block C: authorized admin, 21 probes, 21 PASS, 0 FAIL

Ran 19:14-19:19. Every dashboard operation works for the admin UID, and
TRUNCATE is still denied even for the admin (by design: no TRUNCATE grant).

| Probe | Test | Result |
|---|---|---|
| C1 | admin tools SELECT | PASS (494 rows) |
| C2 | admin price_changes SELECT | PASS (12 rows) |
| C3 | admin newsletter SELECT | PASS (0 rows, empty table, read allowed) |
| C4 | admin submissions SELECT | PASS (0 rows, empty table, read allowed) |
| C5 | admin site_settings SELECT | PASS (2 rows) |
| C6 | admin tools INSERT | PASS |
| C7 | admin tools UPDATE | PASS (1 row) |
| C8 | admin tools DELETE | PASS (1 row) |
| C9 | admin price_changes INSERT | PASS |
| C10 | admin price_changes DELETE | PASS (1 row) |
| C11 | admin newsletter INSERT | PASS |
| C3b | admin newsletter SELECT sees inserted row | PASS (1 row) |
| C12 | admin newsletter UPDATE | PASS (1 row) |
| C13 | admin newsletter DELETE | PASS (1 row) |
| C14 | admin submissions INSERT | PASS |
| C4b | admin submissions SELECT sees inserted row | PASS (1 row) |
| C15 | admin submissions UPDATE | PASS (1 row) |
| C16 | admin submissions DELETE | PASS (1 row) |
| C17 | admin site_settings UPSERT | PASS |
| C18 | admin site_settings DELETE | PASS (1 row) |
| C19 | admin tools TRUNCATE | PASS (denied 42501) |

Simulation totals: A 20/20, B 16/16, C 21/21. 57/57 PASS.

### 7.4 Live REST verification, 13 probes, 13 PASS

Ran from the terminal with the publishable anon key. Two runs were needed
because the first version of the probe script had two defects (see 8.3
and 8.4). The corrected run, plus manual confirmation of the two count
probes, gives 13/13 PASS in behaviour.

| Probe | Test | Result |
|---|---|---|
| R1 | anon reads the full tools catalog | PASS (HTTP 206, Content-Range total 494) |
| R2 | anon reads price_changes | PASS (HTTP 206, Content-Range total 12) |
| R3 | anon cannot INSERT into tools | PASS (HTTP 401, 42501) |
| R4 | anon cannot PATCH tools | PASS (HTTP 401, 42501) |
| R5 | anon cannot DELETE from tools | PASS (HTTP 401, 42501) |
| R6 | anon cannot read newsletter_subscribers | PASS (HTTP 401, 42501) |
| R7 | anon cannot read submissions | PASS (HTTP 401, 42501) |
| R8 | anon cannot read site_settings | PASS (HTTP 401, 42501) |
| R9 | anon newsletter insert, valid email | PASS (HTTP 201) |
| R10 | anon newsletter insert, empty email | PASS (HTTP 401, RLS) |
| R11 | anon submission insert, status approved | PASS (HTTP 401, RLS) |
| R12 | anon submission insert, with reason | PASS (HTTP 401, RLS) |
| R13 | anon submission insert, status omitted | PASS (HTTP 201) |

PostgREST maps Postgres 42501 to HTTP 401, not 403. R1/R2 return HTTP 206
because a limit is applied with count=exact; the Content-Range total is
the check that matters (494 and 12). R9 and R13 each created one real test
row; both were deleted afterwards and the deletion was verified (0 rows
remaining). No other test row survives.

The R9/R13 success also functionally verifies the sequence grants live:
the inserts received their serial ids through the API.

### 7.5 Live Task 03 dry-run sync, PASS

Ran 19:25, terminal, dry-run only, never validated, no build:
`SUPABASE_URL=... SUPABASE_ANON_KEY=... node
scripts/sync-from-supabase.mjs --mode=dry-run`. Exit 0.

Output: "Validation passed: 494 tools fetched, 0 new, 0 deleted, 0 row(s)
with documented fact changes, 494 row(s) adopting new website/logoUrl
fields. Dry run complete. No files were modified."

This proves the Task 04 grants work for the sync read path (anon SELECT
over REST, paginated, 494 rows) and the 42501 is resolved for the intended
public reads. The 494 website/logoUrl adoptions are expected and harmless
in dry-run: the local catalog has no website or logoUrl fields at all, so
the first validated sync would adopt them once and then protect them like
other facts.

### 7.6 Catalog fingerprints, before and after

| File | Before Task 04 | After Task 04 |
|---|---|---|
| data/tools.json | c1ecc4069158ab81a62aa1387ad921c9 | c1ecc4069158ab81a62aa1387ad921c9 (unchanged) |
| data/meta.json | 35296c9556832d54efe3797ccf2d03a1 | 35296c9556832d54efe3797ccf2d03a1 (unchanged) |

Counts after: tools 494, price_changes 12, newsletter_subscribers 0,
submissions 0, site_settings 2. No catalog data changed at any point.

### 7.7 Public forms still work

The live site forms were checked in code, not by submitting a fake
signup. lib/newsletter.js and app/submit-a-tool/page.jsx both use plain
supabase-js `.insert()` with no `.select()` chained. The installed
supabase-js (2.120.0, postgrest-js) sends `Prefer: return=minimal` for
such inserts, so no read-back is attempted and the anon INSERT grant is
enough. The live REST probes R9 and R13 confirm the same path end to end
(HTTP 201). Before this fix these inserts failed entirely (no grant), so
the forms fell back to localStorage; after it, they reach Supabase.

## 8. Verification anomalies found and resolved

Four discrepancies appeared during live verification. All four were in the
test scripts or their transcription, not in the database. Each was chased
to a direct check before it was recorded.

### 8.1 A20 printed FAIL: a transcription typo in the pasted script

The Block A run reported 19 PASS and 1 FAIL (A20). The file
03-verify-rls-simulation.sql is correct: its A20 exception branch prints
PASS. The parent introduced the typo when pasting the script into the
browser task (both branches printed the FAIL text). The real behaviour
was verified directly: anon DELETE on submissions fails with 42501
permission denied. A20 is therefore PASS by direct verification, and
Block A is 20/20 in behaviour. Lesson: paste probe scripts from the file
without retyping, and treat a single printed FAIL as a lead to check, not
as a result.

### 8.2 A10 cited a CHECK constraint that does not exist

The Block A A10 line reported the empty-email denial as 23514, "new row
violates check constraint newsletter_subscribers_email_check". The Block B
constraint listing (7 constraints, matching the schema file exactly) had
no such constraint, so the A10 error text was questioned. Two direct
checks settled it: D1, a lookup of that constraint name, returned 0 rows;
D2, an empty-email insert as anon, failed with 42501, "new row violates
row-level security policy for table newsletter_subscribers". Conclusion:
no CHECK constraint exists on the newsletter email column, the denial
mechanism is the RLS policy (42501), and the 23514 text in the Block A
report was a transcription artifact from that run's re-typed probe lines.
The A10 outcome (denied) was correct either way. The live schema matches
supabase-schema.sql exactly.

### 8.3 REST script defect 1: HTTP status read from the proxy line

The first run of 04-rest-probes.sh read the status from the first line of
curl's -D headers file. On this VM the requests route through a proxy, so
the first line is always "HTTP/1.1 200 Connection Established" and every
probe read status 200. The bodies still proved the denials (42501). Fixed:
status is now captured with curl -w "%{http_code}". The real status for a
PostgREST 42501 denial is 401, not 403, so denial probes now expect 401.

### 8.4 REST script defect 2: return=representation on R9/R13

The first run sent "Prefer: return=representation" on R9 and R13. That
makes PostgREST SELECT the inserted row back, and anon has no SELECT on
those tables by design, so the read-back failed and the whole request
rolled back. The real public forms do not do this (see 7.7), so the probes
now send no Prefer header, matching the forms exactly. Manual curls
without the header returned HTTP 201 for both inserts, confirming the
forms work after the migration.

### 8.5 REST script defect 3: 206 is not a failure

The corrected run printed R1/R2 as FAIL because it expected HTTP 200.
PostgREST returns 206 for a limited query with count=exact. Manual
re-checks confirmed R1 is HTTP 206 with Content-Range 0-0/494 and R2 is
HTTP 206 with Content-Range 0-0/12. probe_count now accepts 200 or 206.

## 9. Rollback procedure

If the migration ever needs to be undone, run
`02-rollback-to-role-only.sql` in the SQL Editor as one transaction. It
restores the exact before-state: the 10 original policies verbatim and the
old grants (REFERENCES, TRIGGER, TRUNCATE for anon and authenticated, no
SELECT/INSERT/UPDATE/DELETE). The rollback was tested locally in pglite
and restores exactly.

Warning: rolling back re-opens both original problems. The role-only
policies become live again (any signed-in user counts as admin), the
public forms can approve themselves again, and the REST API returns 42501
for every call because the grants are gone. Rollback is an emergency
revert only, not a desired state. The pre-change snapshot
(schema-before-task04.sql plus tools.json and meta.json copies) is in the
task04 backup directory if the schema ever needs to be compared.

## 10. Remaining issues

These are known, out of scope for this task, or need the user's own
action. None of them blocks the security fix.

1. Duplicate-email existence oracle. A public newsletter insert with an
   email that already exists returns 23505, which tells the caller that
   the address is subscribed. The form already maps 23505 to a
   "duplicate" message. Acceptable for a newsletter, but it is an
   information leak by design.
2. created_at is settable on public inserts. The public insert policies
   do not restrict the created_at column, so a crafted request could set
   it. The admin dashboard does not rely on it, and the values are
   visible only to the admin.
3. Empty-string name or url is possible on public submission inserts.
   The policy blocks status and reason but does not require non-empty
   name or url. The admin reviews every submission before it goes live,
   so the exposure is a junk row, not a live page.
4. The admin dashboard has no frontend role check. An ordinary signed-in
   user who opens /admin/ sees load errors instead of a clean "not an
   admin" message. Cosmetic only; the database denies them.
5. GRANT ON ALL SEQUENCES covers only sequences that exist now. A future
   table with a serial id would need its sequence grant added.
6. The 03 verification script hardcodes the live counts (494/12/2). It
   will need its numbers updated if the catalog grows.
7. The 59 historical price-change records still live only in the local
   tools.json updates arrays; only 12 were flattened into price_changes.
   Reconciliation is a separate task.
8. The Task 03 sync files are still local-only. Before they reach GitHub,
   SUPABASE_URL and SUPABASE_ANON_KEY must be set in the Vercel project
   environment, or builds will fail loudly by design.
9. RESOLVED 3 Dec 2026 ~19:37. The end-to-end admin UI login is now
   verified: the user signed in at theaifact.com/admin/ with their own
   password and the dashboard loads, showing stats that match Supabase
   exactly (494 tools, 354 with free plan, 140 no free plan, 41
   commercial-blocked, 0 newsletter subscribers, 0 pending submissions, 12
   price changes this month). This also confirms the admin read path works
   over REST in the real dashboard, which could not have worked before
   Task 04.

## 11. Production deployment status

No deployment happened in this task, by the brief. No push to GitHub
(repo stays at 126 commits), no production build, no Vercel change, no
catalog data change, no new account. The only live change is the Supabase
migration itself, which was authorized. The Task 03 sync files remain
local-only and uncommitted.

## 12. Files

Local only, not uploaded to GitHub.

- This report:
  `~/workspace/theaifact-site/docs/PHASE-1-TASK-04-DATABASE-SECURITY.md`
- Migration and verification (task04 backup directory):
  `~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task04-2026-12-03/`
  - `01-security-migration.sql` (applied live 3 Dec 2026, 18:55-19:01)
  - `02-rollback-to-role-only.sql`
  - `03-verify-rls-simulation.sql` (57 probes)
  - `04-rest-probes.sh` (13 probes, corrected)
  - `implementation-notes.md`
  - `schema-before-task04.sql`, `tools.json.local-2026-12-03.json`,
    `meta.json.local-2026-12-03.json` (pre-change snapshot)
  - `verification-log.md` (parent-kept run log)
- Updated canonical schema:
  `~/workspace/goals/ai-tools-facts-directory/hidden_files/supabase-schema-task04.sql`
  (the before-file `supabase-schema.sql` is untouched and byte-identical)

## Verdict

PASS. The 42501 is resolved for the intended public reads, the admin is
authorized by an explicit UID allowlist instead of by role, ordinary
signed-in users have no more access than visitors, and the public forms
can no longer approve themselves. Verified live: 57/57 simulation probes,
13/13 REST probes, one dry-run sync with exit 0, catalog fingerprints
unchanged, no test row survives. Task 05 was not started.
