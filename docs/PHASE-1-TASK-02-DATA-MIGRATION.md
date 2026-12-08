# Phase 1, Task 02: Supabase Data Migration and Integrity

- Project: theaifact.com (AI Tools Facts Directory)
- Date: 2 Dec 2026, verification sessions 23:24 to 23:32, 23:34 to 23:55, and 23:59 to 00:05 (+06)
- Report file: `~/workspace/theaifact-site/docs/PHASE-1-TASK-02-DATA-MIGRATION.md` (local only, not uploaded to GitHub)
- Status: migration complete in count, integrity FAIL on 33 of 494 rows. No fix applied in this task. Remediation is documented below and needs the user's go-ahead.

## 1. Scope and restrictions

This task completed and verified the Supabase data migration only. It followed the Task 02 brief exactly:

- No production build, no Vercel deployment, no push to main.
- The prebuild sync was never run against production data.
- No admin user was created in this task (the user created the admin account themself before this task started; its login verification is a separate item and is still pending).
- No RLS policy was modified, no redesign, no new feature, no paid service, no exposed credential.
- No scheduled task was permanently disabled. The daily new-tool watch cron (about 09:06 Asia/Dhaka) did not run during the verification window and did not interfere.
- No record was deleted and no Supabase value was overwritten in this task.
- The remaining 59 historical update records (present in `data/tools.json` `updates` arrays, only 12 flattened into `price_changes`) are reconciled in a separate task, not here.
- The prebuild guard risk found in Task 01 is deferred to Task 03. Nothing in this task starts Task 03.

## 2. Counts

| Source | Tools | Distinct slugs | Price changes |
| --- | --- | --- | --- |
| Local `data/tools.json` (initial, 23:23) | 494 | 494 | n/a (71 update entries across 34 tools) |
| Local `data/tools.json` (final, unchanged) | 494 | 494 | same |
| Supabase `public.tools` (initial, Q1) | 494 | 494 | 12 |
| Supabase `public.tools` (final, CSV export) | 494 | 494 | 12 |

Local meta stats (`data/meta.json`): total 494, withFree 354, noFreeAtAll 140, commercialBlocked 41, lastChecked 2026-12-02. Unchanged by this task.

## 3. Imported, missing, duplicate records

- Imported in this task: 0 rows. The migration was already complete in count when this task started, so nothing was imported, re-imported, deleted, or overwritten.
- Missing records: 0. Every local slug is present in Supabase, and every Supabase slug is present locally.
- Duplicate records: 0. Supabase holds 494 distinct slugs, confirmed by SQL count and by the CSV export (494 rows, 494 unique slugs).
- Unexpected records: 0. No slug exists in Supabase that is not in the local catalog.

## 4. Verification results

Each check is marked PASS, FAIL, or BLOCKED, with the evidence used.

- V1 Local catalog count is 494. PASS. Counted from `data/tools.json` on disk.
- V2 Supabase catalog count is 494. PASS. Confirmed twice: SQL `count(*)` (Q1) and the CSV export of Query A (494 rows).
- V3 Slug set identity. PASS. Slug MD5 is identical on both sides: `79d573ceaa8839911b3d39f50f8e4315`. All 494 slugs present, none missing, none unexpected, no duplicates.
- V4 `added_at` distribution identical. PASS. 2026-11-29: 250, 2026-11-30: 155, 2026-12-01: 20, 2026-12-02: 69 on both sides.
- V5 Required field completeness. PASS. No null or bad values in name, free_detail, paid_label, or updates (Q8). Website is non-null for all 494 rows in Supabase. Logo URL is NULL for all 494 rows, as seeded (see Section 6).
- V6 `has_free` distribution. FAIL. Supabase true 363 / false 131. Verified true 354 / false 140. 9 tools differ.
- V7 `comm_status` distribution. FAIL. Supabase na 367, no 41, paid 14, yes 40, yes-caveat 32. Verified na 361, no 41, paid 14, yes 45, yes-caveat 33. 6 tools differ.
- V8 `last_checked` distribution. FAIL. Supabase 2026-11-29: 144, 2026-11-30: 81, 2026-12-01: 200, 2026-12-02: 69. Verified 139, 80, 206, 69. 10 tools differ.
- V9 `paid_num` values. FAIL. Supabase sum 16677.68. Verified sum 16851.40, a difference of 173.72. 24 tools differ.
- V10 `card_required`. FAIL. Supabase true 37. Verified true 40. 3 tools differ.
- V11 Update history lengths. FAIL. Supabase 67 entries across 32 tools. Verified 71 entries across 34 tools. 4 tools differ.
- V12 Alternatives lengths. FAIL. Supabase 1384 total. Verified 1392 total. 8 tools have 2 alternatives in Supabase and 3 in the verified catalog. Empty alternatives is 9 on both sides.
- V13 Per-row comparison of 8 fields (has_free, comm_status, last_checked, paid_num, card_required, updates length, alternatives length). FAIL. 29 rows differ on at least one of the 8 fields. 465 rows match on all 8.
- V14 Scalar text fields per row (name, category, vendor, website, tagline, free_detail, free_short, paid_label, comm_label, catch_text, best_for, official_url, compared as one MD5 per row). FAIL. 31 rows differ. The set is the 29 rows from V13 except tavily, plus make, replika, and skedpal.
- V15 JSON array fields per row (free_pros, free_cons, paid_pros, paid_cons, use_cases, alternatives, updates, compared as one MD5 per row). FAIL. 31 rows differ. The set is the 29 rows from V13 except tavily, plus litmaps, replika, and skedpal.
- V16 Combined row-level divergence. FAIL. 33 of 494 rows (6.7 percent) differ on at least one compared value. 461 rows match on everything compared. The full list is in Section 5.
- V17 Content fingerprint (Q10, MD5 over slug, name, category, has_free, comm_status, paid_num, paid_label, free_short, last_checked, added_at). FAIL. Local `0cb6fabe41476bf8e7f34d1bd83318c2`, Supabase `aad2db0e9f36dd792f1148756be43d16`. Consistent with the 33 diverged rows.
- V18 Price change records, count. PASS. 12 rows in `public.price_changes`, matching the seed.
- V19 Price change records, content. PASS. Per-row MD5 of `change_text` matches the seed for all 12 rows (cline 3, colossyan 3, continue 1, deepgram 1, elicit 2, jamie 2, all dated 2026-12-01). Note: the Q12 aggregate MD5 differed only because rows sharing the same slug and date have no deterministic order inside `string_agg`. The per-row comparison is the correct check and it passes.
- V20 Website and logo columns. PASS with a noted asymmetry. Supabase holds a website URL for all 494 tools, taken from the seed. The local code has no `website` field at all, and logo URL is NULL for all 494 rows in Supabase (the code has no `logo_url` field either; logos are initials tiles in code). This is the known Task 01 P0 gap: a prebuild sync from Supabase would drop the website values from the local file, because the local schema has no column for them.
- V21 Site settings seeds. PASS. `site_settings` holds GA4 measurement ID G-TSTM8FKTDH and GSC status "verified 2026-12-02, sitemap submitted 1045 pages".
- V22 RLS policies present. PASS. All 10 policies from the schema exist live and match the schema file.
- V23 Anon and authenticated grants. FAIL. The `anon` and `authenticated` roles hold only REFERENCES, TRIGGER, and TRUNCATE on `tools` and `price_changes`. They hold no SELECT, INSERT, UPDATE, or DELETE grants. The 10 RLS policies therefore cannot take effect for the public read path. Consequence, verified directly: a REST request with the publishable anon key returns Postgres error 42501, "permission denied", hint "GRANT SELECT ON public.tools TO anon". The prebuild sync's fetch would fail the same way today and its fail-safe would silently keep the local file. Fixing grants is Task 03 scope and was not changed here.
- V24 No concurrent writes or interference during verification. PASS. The table was stable across three sessions: the Q1 to Q17 aggregates at 23:24 to 23:32 match the CSV aggregates at 23:34 to 23:55 exactly, and the md5 CSVs at 23:59 to 00:05 are consistent with them. No build, deploy, or sync ran. The admin user creation (done by the user before this task) touched Supabase Auth only, not the catalog tables.
- V25 "Table was changing during verification" claim. REFUTED. The second browser task reported that rows changed between views minutes apart, including different slugs (affinity, agent-gpt, agentx, and others) in rows 11 to 42 of the first run. The CSV export of that exact first run (f1, 17:34 UTC) shows the expected slugs (ahaslides, ahrefs, and others) and is byte-identical to the fresh re-run (f7, 17:55 UTC). The grid readings were unreliable; the CSV exports are the authoritative record. The table did not change.
- V26 Three unaccounted rows on the last page. RESOLVED. The OFFSET 400 grid view showed 91 slugs, but the page CSV (f5) holds all 94 rows. The three rows the grid view missed are zencoder, zoho-show, and zotero (rows 492 to 494).
- V27 No new tools since the audit. PASS. The local catalog is still 494 tools, unchanged since 2 Dec. The daily watch cron has not added tools since.
- V28 Seed files match the local catalog. PASS. The master seed file, the per-statement files, and the 10-row chunk files were parsed and compared against `data/tools.json` on all 8 fields from V13. Zero differences across 494 rows. The seed files, the chunk files, and the live site all agree; Supabase is the outlier.

## 5. The 33 diverged rows

"Sup" is the value in Supabase. "Verified" is the value in the seed files, the chunk files, and the local catalog (which is also what theaifact.com serves today). All three file sources agree.

Whole chunks affected: `stmt_04_c.sql` 10 of 10 rows differ, `stmt_08_b.sql` 10 of 10 rows differ, `stmt_08_c.sql` 10 of 10 rows differ. Singletons: tavily in `stmt_02_b.sql` (last_checked only), make in `stmt_01_a.sql` (scalar text only), litmaps in `stmt_04_e.sql` (JSON arrays only). All other 44 chunks match fully.

| Slug | Chunk | What differs (Sup vs verified) |
| --- | --- | --- |
| akiflow | 04_c | last_checked 2026-11-29 vs 2026-12-01; card_required false vs true; alternatives 2 vs 3; text and JSON differ |
| asana | 04_c | comm_status na vs yes; last_checked 2026-11-29 vs 2026-12-01; paid_num 13.49 vs 10.99; updates 0 vs 2; alternatives 2 vs 3; text and JSON differ |
| capacities | 04_c | comm_status na vs yes; last_checked 2026-11-29 vs 2026-12-01; paid_num 10 vs 11.99; alternatives 2 vs 3; text and JSON differ |
| clickup | 04_c | last_checked 2026-11-29 vs 2026-12-01; paid_num 7 vs 9; alternatives 2 vs 3; text and JSON differ |
| hex | 04_c | last_checked 2026-11-29 vs 2026-12-01; paid_num 24 vs 36; alternatives 2 vs 3; text and JSON differ |
| mem | 04_c | last_checked 2026-11-29 vs 2026-12-01; paid_num 10 vs 9; alternatives 2 vs 3; text and JSON differ |
| motion | 04_c | alternatives 2 vs 3; text and JSON differ |
| notion-ai | 04_c | has_free true vs false; paid_num 10 vs 20; text and JSON differ |
| renderforest | 08_b | paid_num 14.99 vs 15; text and JSON differ |
| researchpal | 08_b | paid_num 12 vs 8.25; text and JSON differ |
| rev | 08_b | paid_num 14.99 vs 29.99; text and JSON differ |
| reverso | 08_b | paid_num 6.99 vs 9.99; text and JSON differ |
| routine | 08_b | last_checked 2026-11-30 vs 2026-12-01; paid_num 10 vs 5; updates 0 vs 1; text and JSON differ |
| runpod | 08_b | has_free true vs false; paid_num 0.06 vs 0; text and JSON differ |
| scholarai | 08_b | has_free true vs false; text and JSON differ |
| scinapse | 08_b | paid_num 9.99 vs 23; text and JSON differ |
| scisummary | 08_b | has_free true vs false; paid_num 6.99 vs 15; text and JSON differ |
| seaart-ai | 08_c | comm_status na vs yes; paid_num 9.99 vs 5.99; text and JSON differ |
| seo-ai | 08_c | has_free true vs false; paid_num 49 vs 149; text and JSON differ |
| seo-writing-ai | 08_c | has_free true vs false; paid_num 14 vs 19; text and JSON differ |
| serpstat | 08_c | has_free true vs false; paid_num 59 vs 69; card_required false vs true; text and JSON differ |
| slidebean | 08_c | has_free true vs false; paid_num 12 vs 10; text and JSON differ |
| slidesai | 04_c | last_checked 2026-12-01 vs 2026-11-29; paid_num 10 vs 12; updates 1 vs 0; text and JSON differ |
| slidespeak | 08_c | has_free true vs false; paid_num 12 vs 29; text and JSON differ |
| snappa | 08_c | comm_status na vs yes; paid_num 15 vs 10; card_required false vs true; text and JSON differ |
| sourcely | 08_c | paid_num 9.99 vs 17; text and JSON differ |
| sourcery | 08_c | comm_status na vs yes; paid_num 24 vs 15; text and JSON differ |
| tavily | 02_b | last_checked 2026-12-01 vs 2026-11-29 only; text and JSON match |
| visme | 04_c | comm_status na vs yes-caveat; last_checked 2026-11-29 vs 2026-12-01; updates 0 vs 2; alternatives 2 vs 3; text and JSON differ |
| make | 01_a | scalar text fields differ (which field is not localized); 8 fields and JSON match |
| replika | 08_b | scalar text fields differ; JSON arrays differ; 8 fields match |
| skedpal | 08_c | scalar text fields differ; JSON arrays differ; 8 fields match |
| litmaps | 04_e | JSON arrays differ; scalar text and 8 fields match |

Notes on the pattern:

- The Supabase values for most of the 33 look like an older snapshot (last_checked 2026-11-29 instead of 2026-12-01, fewer alternatives and updates, different prices, has_free true where the verified catalog says false). Two rows go the other way (slidesai and tavily have last_checked 2026-12-01 in Supabase and 2026-11-29 in the verified catalog; slidesai has 1 update in Supabase and 0 in the verified catalog). So the Supabase rows are a different snapshot, not uniformly older or newer.
- The count coincidence is noted and unexplained: the 1 Dec monthly refresh rebuilt 33 tools, and 33 rows differ here. No evidence links the two; the chunk files on disk were all written at the same second (22:02:43) and were not regenerated after feeding.
- The mechanism is unresolved. The only writer to Supabase was the seeding itself (the tables were created fresh that evening and no other writer existed; the admin user did not exist until after seeding finished). The same seeding session already had two caught paste corruptions (prezi in chunk 4b, recpix in chunk 9d), which shows the manual chunk feeding channel was lossy. The three whole-chunk divergences are consistent with corrupted feeding of those chunks, but the exact point of corruption cannot be recovered from the files.
- Within-row localization was not done for the text and JSON MD5 differences (make, replika, skedpal, litmaps, and the text or JSON parts of the other rows). The MD5s prove something differs; they do not say which field or array element. The remediation replaces the whole row, so localization is not needed for the fix.

## 6. Data conflicts

- Conflict 1: 33 rows hold values in Supabase that disagree with the verified catalog (Section 5). Three file sources (master seed, chunk files, local tools.json) agree with each other and with what the live site serves. Supabase is the single outlier, and no legitimate writer existed that could have produced newer values. The verified catalog is authoritative.
- Conflict 2: RLS policies say public read is allowed (tools and price_changes have public SELECT policies), but the roles hold no SELECT grant, so the public read path is denied (error 42501). Policy and grant disagree. This is a Task 03 fix.
- Conflict 3: Supabase holds a website URL for all 494 tools, but the local code schema has no website column and no logo_url column. The prebuild sync would drop the website values if it ran (Task 01 P0). This is a Task 03 fix.
- Conflict 4 (resolved in this task): the Q12 aggregate price MD5 differed between the seed file and Supabase. Resolved by per-row MD5 comparison: all 12 rows match exactly. The aggregate difference was a tie-ordering artifact in `string_agg`, not a data difference.

## 7. Backups and evidence

All under `~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task02-2026-12-02/`:

- `tools.json.local-2026-12-02.json` and `meta.json.local-2026-12-02.json`: local catalog snapshot taken at task start.
- `tools.supabase-2026-12-02.json` and `price_changes.supabase-2026-12-02.json`: the REST export attempts, which contain only the 42501 permission-denied error JSON, not data. Kept as evidence of the grant failure.
- `verify-A-p1-first-run-1734.csv`, `verify-A-p2-1742.csv`, `verify-A-p3-1745.csv`, `verify-A-p4-1748.csv`, `verify-A-p5-1753.csv`: Query A exports (slug, has_free, comm_status, last_checked, paid_num, card_required, updates length, alternatives length), 494 rows total.
- `verify-A-p1-fresh-1755.csv`: fresh re-run of page 1, byte-identical to the first run.
- `verify-B-1754.csv`: Query B export (tool_slug, change_date, change_text MD5), 12 rows.
- `md5-p1-1800.csv` through `md5-p5-1805.csv`: per-row text and JSON MD5 exports, 494 rows total.
- `seed_fields.json`: parsed seed values per slug (website, logo, has_free, comm_status, last_checked, added_at, paid_num, card_required).
- `local_row_md5.json`: locally computed per-row text and JSON MD5s used for the comparison.

The current Supabase values for the 33 diverged rows are preserved in these CSVs, so the remediation below is reversible.

## 8. Unresolved issues

1. 33 rows in Supabase hold wrong values (Section 5). Remediation: targeted idempotent re-import of those 33 rows from the verified seed files (`seed_chunks/stmt_01_a.sql`, `stmt_02_b.sql`, `stmt_04_c.sql`, `stmt_04_e.sql`, `stmt_08_b.sql`, `stmt_08_c.sql`), then re-verify the aggregates and the per-row MD5s. NOT done in this task: the user was offline, and overwriting 33 rows of production data needs their go-ahead even though the evidence says the seed values are authoritative and the current values are preserved in the backups.
2. Anon and authenticated roles lack SELECT (and INSERT, UPDATE, DELETE) grants on `tools` and `price_changes`. Public API read is denied today. Task 03 scope.
3. Prebuild guard is still too weak (Task 01 P0): a 300-row partial table would pass the 50 percent guard, and the sync drops website and logo_url. Do NOT run `npm run build` until Task 03 hardens it. Note the new urgency: with 33 rows wrong in Supabase, a sync that did run would import wrong values into the local catalog.
4. The 59 historical update records still live only in `data/tools.json` `updates` arrays; only 12 were flattened into `price_changes`. Separate task, as briefed.
5. Within-row localization for the text and JSON differences (Section 5 notes) was not done. A full-row export after the Task 03 grant fix would close it, but the re-import fix does not depend on it.

## 9. Production deployment status

Untouched. No build was run, no deployment was triggered, no code was pushed to GitHub (repo stays at 124 commits), the prebuild sync was never run, no RLS policy or grant was changed, no cron was changed. The live site at theaifact.com still serves the 494-tool code from the local catalog, which this task did not modify.

## 10. Method

- Read-only SQL in the Supabase SQL Editor (cloud browser, Environment 1): 17 aggregate and integrity queries (Q1 to Q17), then per-row Query A (494 rows, paged by 100) and Query B (12 rows), then per-row text and JSON MD5 queries (494 rows, paged by 100). All results were captured as CSV exports and diffed locally with Python against `data/tools.json` and the parsed seed files.
- The seed master file, the per-statement files, and the 10-row chunk files were parsed independently and compared against the local catalog on all 8 structured fields. Zero differences.
- The REST export was attempted with the publishable anon key and failed with 42501, confirming the grant finding from the live privilege query (Q16).
- No em dash character is used in this report, per the theaifact content rule.
