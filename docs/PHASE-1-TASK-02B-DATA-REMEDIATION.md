# Phase 1, Task 02B: Supabase Data Integrity Remediation

- Project: theaifact.com (AI Tools Facts Directory)
- Date: 3 Dec 2026, work 08:30 to 10:23 (+06)
- Report file: `~/workspace/theaifact-site/docs/PHASE-1-TASK-02B-DATA-REMEDIATION.md` (local only, not uploaded to GitHub)
- Status: PASS. All 33 diverged rows are now corrected and verified. Every acceptance criterion in Section 9 passes. No unresolved conflicts remain.

## 1. Scope and restrictions

This task remediated the 33 diverged records found in Task 02, and nothing else. It followed the Task 02B brief exactly:

- No `npm run build`, no Vercel deployment, no push to main.
- The production prebuild sync was never run.
- No RLS policy change, no grant change, no authentication change.
- No admin-dashboard production write tests.
- The remaining 59 historical update records (present in `data/tools.json` `updates` arrays, only 12 flattened into `price_changes`) were NOT reconciled here; that is a separate task.
- No new feature, no paid service, no exposed credential.
- No scheduled task was permanently disabled. The daily new-tool watch cron updates the artifact catalog only, never Supabase, so it cannot interfere with this task.
- Corrections were targeted to the affected slugs only. No delete, no truncate, no re-import of all 494 rows, no duplicate price-change records.
- Task 03 was not started.

## 2. Initial state

Task 02 (completed 3 Dec 2026, 00:10) left this baseline: Supabase `public.tools` held 494 tools and 494 distinct slugs, but 33 of 494 rows (6.7 percent) held wrong values; 461 rows matched the verified local catalog on everything compared. `public.price_changes` held 12 rows.

Events between Task 02 and Task 02B:

- At 08:23 on 3 Dec the user approved the fix ("Yes, fix the 33 rows"). Under that approval, `fix_stmt_04_c.sql` ran successfully in the SQL Editor at 08:26 to 08:29 and corrected 10 rows (slidesai, visme, akiflow, asana, capacities, clickup, hex, mem, motion, notion-ai).
- `fix_stmt_08_b.sql` was sent to the same browser task at about 08:29. The Task 02B brief then arrived at 08:30 requiring backup first, so the browser window was closed immediately.
- Step A recheck (08:34 to 08:44, read-only SELECTs) proved `fix_stmt_08_b.sql` did NOT execute: current aggregates equalled the Task 02 pre-fix aggregates plus the 04_c fix only, on all 14 metrics compared. Remaining work at the start of Task 02B was exactly 23 rows: the 10 rows of `stmt_08_b`, the 10 rows of `stmt_08_c`, and the 3 singles (make, tavily, litmaps).

## 3. Complete recoverable backup (Section 1 of the brief)

Backup directory: `~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task02b-2026-12-03/`

### 3.1 What was backed up

- Local catalog: `tools.json.local-2026-12-03.json` (md5 `c1ecc4069158ab81a62aa1387ad921c9`) and `meta.json.local-2026-12-03.json` (md5 `35296c9556832d54efe3797ccf2d03a1`), copied before any change.
- Current Supabase values for all 23 remaining rows, all 29 `public.tools` columns: `supabase_23_current_values.json` (50,931 bytes). Every md5-covered field in it was accepted only if md5(value) equals the ground-truth md5 read directly from Supabase. Scalar values come from the Task 02 CSV exports, not from the text channel. `created_at` and `updated_at` are text-channel values only and are not fingerprint-covered; they were never a correction target.
- Price changes: the backup uses the seed rows, proven equal to the current Supabase values by the Task 02 md5 check and re-confirmed in Section 8 (FV-C, 12 of 12 match). The text-channel retrieval of `price_changes` showed transcription drift and is superseded.
- Pre-fix values of the 10 rows fixed before this task (04_c): reconstructed from Task 02 evidence as `task02_33_old_diff.json` (8 scalar fields plus text and JSON md5s per row). See the limitation in Section 3.4.
- Field-level diff: `field_diff_23.json` (211,573 bytes), 23 rows, 330 differing fields, each with current Supabase value, local catalog value, proposed corrected value, and reason.
- Retrieval evidence and working files: `fingerprints_p1_p2.csv`, `fingerprints_p3_p10.csv`, `v1.jsonl`, `v2_v7.jsonl`, `price_changes.jsonl` (superseded, see above), `perfield_md5_supabase.json`, `retrieved_f1f6.json`, `retrieved_f7f12.json`, `retrieved_f13f17.json`, `retrieved_g1_reverso.json`, `seed_fingerprints.csv`, `chunk_fingerprints.csv`, `seed_perfield_23.json`, `chunk_rows_23.jsonl`, `aggregate_inference.txt`, `field_diff_skeleton.json`, `field_sources_23.json`, `fields_to_reretrieve.json`, `unresolved_fields_23.json` (empty), `diagnosis.md`, `retrieval_plan.md`, `fingerprints.py`, `verify_fields.py`, `verify_f1f6.py`, `verify_f7f12.py`, `verify_f13f17_g1.py`, `assemble_23.py`, `rollback_and_diff.py`, `gen_corrections.py`, `correction_verify.py`.

### 3.2 How the backup was gathered

CSV downloads from the SQL Editor failed on both cloud browser environments on 3 Dec (files downloaded in the editor with correct row counts but never landed on this VM; whole-filesystem search found no CSV modified after 08:30). Downloads were not retried. The backup was gathered by reading data directly as text through the SQL Editor instead:

- Full fingerprints (text md5 and JSON md5) for all 494 rows were retrieved in 10 queries (R1 to R10) and validated against local: 394 of 394 rows in R3 to R10, and 100 of 100 in R1 and R2, with exactly the 22 fingerprint-visible remaining rows mismatching, as expected.
- Full rows for the 23 conflicting rows were retrieved as `row_to_json` text (V1 to V7 plus P1).
- A transcription problem was found and fixed before any correction: recomputing the fingerprints from the retrieved full rows matched for only 4 of 23 rows. Per-field md5 ground truth was then retrieved for all 23 rows times 19 fields (D1 to D3, E1, E2), and every one of the 196 fields whose value was not yet verified was re-retrieved with a value plus md5 pair (F1 to F17, G1 to G6) until md5(retrieved value) equalled the ground-truth md5. Two channels were caught paraphrasing values (the row_to_json channel on 19 rows, the per-field channel on 5 reverso fields); only a value plus md5 pair or a ground-truth md5 match settles a field. The final backup passed the validation in Section 3.3.
- The seed file and all 51 chunk files were loaded into a local pglite database and fingerprinted: seed equals local 494 of 494, chunks equal local 494 of 494, and both match Supabase on 472 of 494 rows, differing on exactly the same 22 fingerprint-visible rows. The divergent Supabase values exist only in Supabase; they are a third version not present in any file on disk. The mechanism that produced them is unresolved (the only writer to Supabase was the seeding itself, and the same session had two caught paste corruptions), but the correct values are established independently by the local catalog, the seed, and the chunks, all agreeing.

### 3.3 Backup validation

`backup_validation_23.txt`: 23 of 23 rows PASS. Recomputed text md5 and JSON md5 from the backed-up values match the fingerprints retrieved from Supabase. Updates and alternatives counts match the Task 02 CSVs. Aggregate cross-checks agree exactly: paid_num gap sum(local minus current) 149.23; has_free differs on 8 rows, comm_status on 3, card_required on 2, last_checked on 2.

### 3.4 Rollback procedure and test status

`rollback_23.sql` (54,859 bytes): one UPDATE per row restoring all non-slug columns of the 23 rows to their pre-correction values, in a single BEGIN/COMMIT transaction, idempotent. Tested in pglite (local, non-production) in `rollback_test_23.txt`: 23 of 23 rows fully restored. A first test run showed 16 apparent `alternatives` failures that were only JSON key order in the comparison; the comparison was fixed to canonical key order and re-ran to 23 of 23. After a regeneration of the file (see below), the rollback test was re-run: 23 of 23 PASS, idempotent.

One correction to the record: an early regex edit to `rollback_23.sql` corrupted it (a non-greedy pattern spanned from the first UPDATE to tavily and changed 2026-11-30 to 2026-11-29 in all 20 08_b and 08_c rows). It was caught by re-running the rollback test (3 of 23 PASS) and fixed properly by regenerating both `rollback_23.sql` and `field_diff_23.json` from the corrected backup JSON with `rollback_and_diff.py`. After regeneration the diff is 23 rows and 330 differing fields, the rollback file holds 41 occurrences of 2026-11-30 (20 rows times 2 date fields, plus 1 comment), and the rollback test passes 23 of 23.

Limitation, disclosed: the complete recoverable backup and the tested rollback cover the 23 rows corrected under Task 02B. The 10 rows corrected before this task under the earlier approval (04_c batch) have only the partial Task 02 record of their pre-fix values (8 scalar fields plus text and JSON md5s in `task02_33_old_diff.json`), because the Task 02 backup CSVs held only 8 fields per row plus hashes, not complete records. Their correct values are safe in the local catalog and the seed files, so re-applying the fix is always possible; reverting to their wrong pre-fix text and JSON values is not fully possible from the surviving evidence. This gap is what Section 3.1 and 3.2 of this task addressed for the remaining 23 rows, and it did not recur.

## 4. Recheck of current state (Section 2 of the brief)

Step A aggregates (08:34 to 08:44, after the 04_c fix): tools 494; distinct slugs 494; has_free false 132, true 362; comm_status na 364, no 41, paid 14, yes 42, yes-caveat 33; last_checked 2026-11-29: 138, 2026-11-30: 81, 2026-12-01: 206, 2026-12-02: 69; sum(paid_num) 16702.17; card_required true 38; sum updates 70 across 33 tools; sum alternatives 1392; tools with 0 alternatives 9; price_changes 12; website null 0; logo_url not null 0.

These equal the Task 02 pre-fix aggregates plus the 04_c fix only, on all 14 metrics (04_c deltas: has_free minus 1 true; comm na minus 3, yes plus 2, yes-caveat plus 1; last_checked 12-01 plus 6, 11-29 minus 6; paid plus 24.49; card plus 1; updates plus 3 entries and plus 1 tool; alternatives plus 8). If `fix_stmt_08_b.sql` had executed, the aggregates would have been has_free 359/135, paid sum 16732.39, updates 71/34, last_checked 11-30 count 80 not 81. It did not execute.

Remaining gaps versus verified at the start of Task 02B reconcile exactly with the 23 rows: has_free gap 8 (08_b 3: runpod, scholarai, scisummary; 08_c 5: seo-ai, seo-writing-ai, serpstat, slidebean, slidespeak); comm gap na plus 3, yes minus 3 (08_c 3: seaart-ai, snappa, sourcery); paid gap 149.23 (08_b 30.22, 08_c 119.01); card gap 2 (08_c: serpstat, snappa); updates gap 1 entry (08_b routine); last_checked gap (08_b routine plus tavily); alternatives gap 0 (fixed by 04_c). Four rows are text or JSON only with no scalar difference: make, litmaps, replika, skedpal. Tavily is last_checked only.

No concurrent catalog modifications or publishing happened during the remediation window. No build, deploy, or sync ran. The daily watch cron touches the artifact catalog only, not Supabase.


## 5. Field-level discrepancies (Section 3 of the brief)

23 rows, 330 differing fields versus the verified local catalog. The full machine-readable record is `field_diff_23.json` in the backup directory (each field with current Supabase value, local catalog value, proposed corrected value, and reason). The compact table below lists every one of the 330 fields with a short form of the old and new values (scalars in full; text and JSON fields as md5 prefix plus the first 80 characters). The complete verbatim values are in `field_diff_23.json` and `supabase_23_current_values.json`.

Per-row summary:

| Slug | Fields differing | What differs |
| --- | --- | --- |
| litmaps | 1 | alternatives (JSON only) |
| make | 1 | vendor (text only) |
| tavily | 1 | last_checked only |
| renderforest | 14 | tagline, use_cases, paid_pros, free_cons, paid_cons, free_detail, comm_label, paid_label, free_short, alternatives, best_for, catch_text, free_pros, paid_num (14.99 to 15.0) |
| replika | 15 | vendor, tagline, use_cases, paid_pros, official_url, free_cons, paid_cons, free_detail, comm_label, paid_label, free_short, alternatives, best_for, catch_text, free_pros |
| researchpal | 17 | website, tagline, use_cases, paid_pros, official_url, free_cons, paid_cons, category, free_detail, comm_label, paid_label, free_short, alternatives, best_for, catch_text, free_pros, paid_num (12.0 to 8.25) |
| rev | 13 | tagline, use_cases, paid_pros, free_cons, paid_cons, free_detail, paid_label, free_short, alternatives, best_for, catch_text, free_pros, paid_num (14.99 to 29.99) |
| reverso | 18 | website, vendor, tagline, use_cases, paid_pros, official_url, free_cons, paid_cons, category, free_detail, comm_label, paid_label, free_short, alternatives, best_for, catch_text, free_pros, paid_num (6.99 to 9.99) |
| routine | 20 | website, vendor, tagline, use_cases, paid_pros, official_url, free_cons, paid_cons, category, free_detail, updates, comm_label, paid_label, free_short, alternatives, best_for, catch_text, free_pros, paid_num (10.0 to 5.0), last_checked (2026-11-30 to 2026-12-01) |
| runpod | 16 | vendor, tagline, use_cases, paid_pros, free_cons, paid_cons, free_detail, comm_label, paid_label, free_short, alternatives, best_for, catch_text, free_pros, has_free (true to false), paid_num (0.06 to 0.0) |
| scholarai | 15 | tagline, use_cases, paid_pros, free_cons, paid_cons, category, free_detail, comm_label, paid_label, free_short, alternatives, best_for, catch_text, free_pros, has_free (true to false) |
| scinapse | 16 | vendor, tagline, use_cases, paid_pros, free_cons, paid_cons, category, free_detail, comm_label, paid_label, free_short, alternatives, best_for, catch_text, free_pros, paid_num (9.99 to 23.0) |
| scisummary | 17 | tagline, use_cases, paid_pros, official_url, free_cons, paid_cons, category, free_detail, comm_label, paid_label, free_short, alternatives, best_for, catch_text, free_pros, has_free (true to false), paid_num (6.99 to 15.0) |
| seaart-ai | 17 | vendor, tagline, use_cases, paid_pros, official_url, free_cons, paid_cons, free_detail, comm_label, paid_label, free_short, alternatives, best_for, catch_text, free_pros, comm_status (na to yes), paid_num (9.99 to 5.99) |
| seo-ai | 17 | vendor, tagline, use_cases, paid_pros, free_cons, paid_cons, free_detail, comm_label, paid_label, free_short, alternatives, name, best_for, catch_text, free_pros, has_free (true to false), paid_num (49.0 to 149.0) |
| seo-writing-ai | 16 | tagline, use_cases, paid_pros, free_cons, paid_cons, category, free_detail, comm_label, paid_label, free_short, alternatives, best_for, catch_text, free_pros, has_free (true to false), paid_num (14.0 to 19.0) |
| serpstat | 17 | tagline, use_cases, paid_pros, official_url, free_cons, paid_cons, free_detail, comm_label, paid_label, free_short, alternatives, best_for, catch_text, free_pros, has_free (true to false), paid_num (59.0 to 69.0), card_required (false to true) |
| skedpal | 16 | website, tagline, use_cases, paid_pros, official_url, free_cons, paid_cons, category, free_detail, comm_label, paid_label, free_short, alternatives, best_for, catch_text, free_pros |
| slidebean | 16 | tagline, use_cases, paid_pros, official_url, free_cons, paid_cons, free_detail, comm_label, paid_label, free_short, alternatives, best_for, catch_text, free_pros, has_free (true to false), paid_num (12.0 to 10.0) |
| slidespeak | 17 | vendor, tagline, use_cases, paid_pros, free_cons, paid_cons, free_detail, comm_label, paid_label, free_short, alternatives, name, best_for, catch_text, free_pros, has_free (true to false), paid_num (12.0 to 29.0) |
| snappa | 16 | tagline, use_cases, paid_pros, free_cons, paid_cons, free_detail, comm_label, paid_label, free_short, alternatives, best_for, catch_text, free_pros, comm_status (na to yes), paid_num (15.0 to 10.0), card_required (false to true) |
| sourcely | 17 | website, tagline, use_cases, paid_pros, official_url, free_cons, paid_cons, category, free_detail, comm_label, paid_label, free_short, alternatives, best_for, catch_text, free_pros, paid_num (9.99 to 17.0) |
| sourcery | 17 | vendor, tagline, use_cases, paid_pros, free_cons, paid_cons, category, free_detail, comm_label, paid_label, free_short, alternatives, best_for, catch_text, free_pros, comm_status (na to yes), paid_num (24.0 to 15.0) |

Notes on the diff:

- Website differs for 5 rows (researchpal, reverso, routine, skedpal, sourcely). The corrected values are the seed website values, since the local catalog has no website field. Website is non-null for all 494 rows and was preserved everywhere else.
- Name differs for 2 rows (seo-ai, slidespeak).
- Category differs for 7 rows (researchpal, reverso, routine, scholarai, scinapse, scisummary, seo-writing-ai, sourcely). Vendor differs for 8 rows.
- The pattern is mostly an older-looking snapshot (last_checked 2026-11-29 instead of 2026-12-01, fewer alternatives and updates), but slidesai and tavily go the other way, so it is a different snapshot, not uniformly older. No field was left unresolved: `unresolved_fields_23.json` is empty.
- Tavily `added_at` was checked separately (single SELECT, 10:09): added_at is 2026-11-29 in Supabase, equal to local, so it is not a differing field. Only its last_checked differed.

### 5.1 Complete field table (330 fields)

Columns: slug, field, current Supabase value (before correction), proposed corrected value (equal to the verified local value). Text and JSON values are shown as md5 prefix plus the first 80 characters; the full values are in `field_diff_23.json`.

| Slug | Field | Supabase (before) | Corrected (local) |
| --- | --- | --- | --- |
| litmaps | alternatives | json[3] md5=3ce9a563dbaf :: [{"category": "Research", "name": "Research Rabbit", "slug": "research-rabbit"}, | json[3] md5=ddf056172e86 :: [{"category": "Research", "name": "Research Rabbit", "slug": "research-rabbit"}, |
| make | vendor | md5=529a05ca6c12 :: Make | md5=295390e0019a :: Make (Celonis) |
| renderforest | tagline | md5=d96dd6078bfd :: Browser based video, logo and website maker with AI templates and stock footage. | md5=b6554bab8e71 :: Template-based maker for AI videos, logo reveals, intros, explainers and website |
| renderforest | use_cases | json[3] md5=232636fec1d2 :: ["Short social videos from templates", "Quick logo drafts for a new brand", "A s | json[3] md5=4681a5286ff8 :: ["Logo reveals and video intros for a brand", "Explainer videos assembled from t |
| renderforest | paid_pros | json[2] md5=c2d781b4a1fa :: ["Lite is $9.99 per month billed annually", "Pro removes the video watermark and | json[3] md5=fcea32b574df :: ["Watermark removed from the Lite plan up", "AI video and image models included  |
| renderforest | free_cons | json[3] md5=03375a862dbe :: ["Free video quality is 360p with a watermark", "Only 3 logo exports per month o | json[2] md5=ba3795035246 :: ["Free exports are low resolution 360p with a watermark", "Credit meter makes re |
| renderforest | paid_cons | json[2] md5=42b6253f9713 :: ["Monthly billing costs $14.99 per month, well above the annual price", "Lite al | json[3] md5=e3c9597d0d66 :: ["1080p exports need the Pro plan at $39/mo", "Prices have changed several times |
| renderforest | free_detail | md5=969d6a427bb8 :: Free plan at $0: unlimited free video maker, unlimited free logo maker, 1 free w | md5=bdc780598234 :: Free plan with watermarked 360p exports, videos up to 3 minutes, a small monthly |
| renderforest | comm_label | md5=efc4e745720d :: Not stated, the official pricing page does not state a commercial-use rule for t | md5=80f7e30fe7a4 :: Not stated on the pricing page (free exports are watermarked; paid plans add the |
| renderforest | paid_label | md5=9efc93099730 :: Lite $14.99/mo billed monthly · $9.99/mo billed annually | md5=26332f263641 :: Lite $15/mo billed monthly · $9/mo billed annually ($108/yr) |
| renderforest | free_short | md5=0082a1b53265 :: Free: unlimited free video and logo makers, 360p, watermark, 3 logo exports a mo | md5=f56588c8b855 :: Watermarked 360p exports up to 3 minutes · small monthly AI credit allowance |
| renderforest | alternatives | json[3] md5=aa1ec1e952f6 :: [{"category": "Video & Audio", "name": "Animoto", "slug": "animoto"}, {"category | json[3] md5=b73bc7e07ef5 :: [{"category": "Video & Audio", "name": "InVideo AI", "slug": "invideo"}, {"categ |
| renderforest | best_for | md5=2e29af5de0d5 :: People who make social videos, simple logos or a basic website and want one free | md5=c97f45b5e562 :: Small businesses needing quick branded intros, logo reveals and explainer clips  |
| renderforest | catch_text | md5=7be1c59df911 :: Free videos are 360p with a watermark and only 3 logo exports per month, and the | md5=7a03334cf5e8 :: Everything runs on AI credits that reset monthly and do not roll over, Lite caps |
| renderforest | free_pros | json[4] md5=56b42bcf75ce :: ["Free plan needs no card and is permanent", "Unlimited free video and logo make | json[2] md5=b1928824a3e2 :: ["Free plan to test the editor and templates", "Large template library for intro |
| renderforest | paid_num | 14.99 | 15 |
| replika | vendor | md5=f1609dcf71e8 :: Luka Inc. | md5=9cdc38f1b114 :: Luka, Inc. |
| replika | tagline | md5=c185ee3d1516 :: A companion AI chatbot you can chat with, roleplay and build a relationship with | md5=d8a8a96f374b :: Personal AI companion for conversation, journaling, and mood check-ins on iOS an |
| replika | use_cases | json[3] md5=09d749126a57 :: ["Chatting with an AI companion", "Roleplaying conversations", "Emotional suppor | json[3] md5=caa1bfe91e91 :: ["Daily conversation and journaling with an AI friend", "Mood tracking and check |
| replika | paid_pros | json[2] md5=a1960013c54a :: ["Pro unlocks voice calls and advanced features", "Annual billing halves the mon | json[2] md5=52759755841a :: ["Pro unlocks voice calls, romantic partner mode, memory, AR and selfies", "Annu |
| replika | official_url | md5=19cef14ce8f4 :: https://replika.com/pricing | md5=b7055149dea6 :: https://replika.com/ |
| replika | free_cons | json[2] md5=804289136953 :: ["Most advanced features need a paid plan", "Free plan is limited to basic featu | json[2] md5=8833f9eb2c23 :: ["Voice, video, AR, and romantic modes all paywalled", "Message caps can apply d |
| replika | paid_cons | json[2] md5=6feb6b390257 :: ["Monthly billing is $19.99 a month", "Pro is needed for most advanced features" | json[3] md5=7a65e15ac324 :: ["Pro is $19.99/mo on monthly billing", "No public pricing page and prices vary  |
| replika | free_detail | md5=b4ee8c00de3c :: Free plan includes free chat with Replika, and basic voice calls and video calls | md5=57db7cca588c :: Unlimited basic text chat in Friend mode with a basic 3D avatar, daily check-ins |
| replika | comm_label | md5=efc4e745720d :: Not stated, the official pricing page does not state a commercial-use rule for t | md5=14b182a32603 :: Not stated, a personal companion app with no commercial-use rule published |
| replika | paid_label | md5=a71afbaffdc2 :: Pro $19.99/mo billed monthly · $9.99/mo billed annually | md5=d10ab96ce69c :: Pro $19.99/mo billed monthly · annual most commonly cited at $69.99/year ($5.83/ |
| replika | free_short | md5=6a9258ac5894 :: Free plan: chat with Replika, basic voice and video calls | md5=e4263af80d5e :: Unlimited basic text chat in Friend mode, basic avatar and mood tracking |
| replika | alternatives | json[3] md5=b7e4230d6890 :: [{"category": "Chat & Writing", "name": "Character AI", "slug": "character-ai"}, | json[3] md5=535981d70389 :: [{"category": "Chat & Writing", "name": "Character.AI", "slug": "character-ai"}, |
| replika | best_for | md5=3927b2d483de :: People looking for a personal AI companion for conversation, roleplay and emotio | md5=6b9e9eb2cb5e :: Anyone wanting a free AI companion for everyday conversation, journaling, and mo |
| replika | catch_text | md5=2d261f574c39 :: The free plan includes only basic features, so most advanced features need a Pro | md5=83d66fd62ca9 :: Almost everything people download it for (voice calls, romantic partner mode, me |
| replika | free_pros | json[2] md5=b67915528801 :: ["Free plan includes basic chat and calls, no card needed", "No setup, just star | json[4] md5=1f54f96d03f5 :: ["Free tier includes unlimited basic text chat", "Basic avatar and mood tracking |
| researchpal | website | md5=d27de5e2ccfc :: https://www.researchpal.co | md5=27bef70e5a79 :: https://researchpal.co |
| researchpal | tagline | md5=fa5e8aee9498 :: Literature review and research management with automated search, article summari | md5=a87400f72404 :: AI research and writing platform for literature reviews, paper search, citations |
| researchpal | use_cases | json[3] md5=82edfb423688 :: ["Literature reviews for a thesis or paper", "Summarising research articles", "C | json[3] md5=e0f57ccec650 :: ["Draft instant literature reviews from papers", "Search millions of papers and  |
| researchpal | paid_pros | json[2] md5=88f203185561 :: ["Starter is $8 per month billed annually", "Includes literature review and chat | json[2] md5=658333f27f59 :: ["Standard gives unlimited agent chats and projects", "Standard includes full wr |
| researchpal | official_url | md5=efe3932549bf :: https://www.researchpal.co/pricing | md5=4b8cca1076bd :: https://researchpal.co/pricing |
| researchpal | free_cons | json[2] md5=fe09fe51cda2 :: ["Free tier is a trial, not a permanent free plan", "Only 1 project on the free  | json[2] md5=4b9a65af22fc :: ["Free is limited to 1 project and 5 uploaded papers", "Free gives only 5 agent  |
| researchpal | paid_cons | json[2] md5=ff1428d6eb04 :: ["Monthly billing is $12 per month", "No free plan after the trial ends"] | json[2] md5=9d706fe9cd76 :: ["Standard credits are yearly, 1,800 a year, not monthly", "Pro price maths do n |
| researchpal | category | md5=047ebdd23085 :: Research & Knowledge | md5=f027f27d0d54 :: Research |
| researchpal | free_detail | md5=59c7dcef3cb5 :: Free trial: 1 project, 100 searches, 10 PDF uploads, 100 summary pages, 3 free p | md5=88d1e30807e0 :: Free Starter plan exists, no card required to start in secondary checks. It give |
| researchpal | comm_label | md5=efc4e745720d :: Not stated, the official pricing page does not state a commercial-use rule for t | md5=ab1fd831973a :: Not stated, the official pricing page does not state commercial use terms for th |
| researchpal | paid_label | md5=7435ac1e815b :: Starter $8/mo billed annually ($96/yr) · $12/mo billed monthly | md5=df728edfa7a3 :: Standard $8.25/mo billed annually ($99 a year) |
| researchpal | free_short | md5=dde606f953e3 :: Free trial: 1 project, 100 searches, 10 PDFs, 100 summary pages | md5=5799bcecaee2 :: Free Starter, 15 credits a month, 5 agent chats, 1 literature review |
| researchpal | alternatives | json[3] md5=51fea7923a67 :: [{"category": "Research & Knowledge", "name": "Elicit", "slug": "elicit"}, {"cat | json[3] md5=803279b4f3d8 :: [{"category": "Research", "name": "Consensus", "slug": "consensus"}, {"category" |
| researchpal | best_for | md5=1040d121db64 :: Students and researchers doing a literature review who want automated summaries  | md5=e388bab21a0b :: Students drafting literature reviews with citations |
| researchpal | catch_text | md5=a6c1619d2f31 :: The free tier is a one-off trial, not a permanent free plan, and the headline $8 | md5=334fd03cb0c5 :: Prices are SECONDARY, taken from secondary checks of the official pricing page,  |
| researchpal | free_pros | json[3] md5=5eeafc682227 :: ["Free trial needs no card", "Literature review, article summary and chat with p | json[2] md5=cbbf5c51b71d :: ["Free plan with paper search and literature review draft", "Free 15 credits a m |
| researchpal | paid_num | 12.0 | 8.25 |
| rev | tagline | md5=8b4593db4dca :: Transcription, captioning and subtitle services with human and AI options for au | md5=62329ef9e23a :: AI and human transcription, captions and subtitles in one place, with human tran |
| rev | use_cases | json[3] md5=dc381ca0038a :: ["Transcribing interviews and meetings", "Adding captions to videos", "Creating  | json[3] md5=741e1832435d :: ["Transcribing interviews and research recordings", "Producing court-formatted l |
| rev | paid_pros | json[2] md5=2ab7ce9f89ac :: ["Basic is $10.99 per month billed annually", "Unlimited AI transcription on pai | json[3] md5=a7e811e8b8b6 :: ["Human transcripts guaranteed 99%+ accurate, delivered in 12 hours or less", "S |
| rev | free_cons | json[2] md5=95642803606b :: ["Free AI transcription capped at 45 minutes a month", "Human transcription cost | json[2] md5=781a705eaa23 :: ["Free plan is English only and only 45 AI minutes a month", "Free plan caps mul |
| rev | paid_cons | json[2] md5=945857499976 :: ["Monthly billing is $14.99 per month", "Human services are pay-per-minute on to | json[2] md5=74be70540104 :: ["Human transcription costs $1.99 per minute, which gets expensive for long audi |
| rev | free_detail | md5=a0fecdeccada :: Free plan: 45 minutes of AI transcription per month, 10 minutes of AI captioning | md5=365297ecf157 :: 45 AI transcription and caption minutes per month, 1 user, English only, up to 5 |
| rev | paid_label | md5=bf8013edcf71 :: Basic $10.99/mo billed annually · $14.99/mo billed monthly | md5=e47da2701192 :: Essentials $29.99/seat/mo billed monthly · $25.49/seat/mo billed annually |
| rev | free_short | md5=9940002ce0d4 :: Free: 45 min AI transcription, 10 min captioning, 1 hr notes a month | md5=a5c21a5a1c50 :: Free: 45 AI minutes a month, English only |
| rev | alternatives | json[3] md5=524dac33c54c :: [{"category": "Meetings & Transcription", "name": "Otter.ai", "slug": "otter-ai" | json[3] md5=12e003b61b0a :: [{"category": "Meetings & Transcription", "name": "Otter.ai", "slug": "otter-ai" |
| rev | best_for | md5=d1d8c2887c14 :: People who need accurate transcripts and captions for audio and video | md5=11a7a171d8cb :: Professionals and legal teams who need accurate transcripts and the option of hu |
| rev | catch_text | md5=f155b51e3f6f :: Free AI transcription is capped at 45 minutes a month, and human transcription i | md5=5c25d60d3faa :: 45 free minutes a month is small, and the real value (human review, 37+ language |
| rev | free_pros | json[3] md5=1366bd223d36 :: ["Free plan includes AI transcription, captioning and notes", "Human transcripti | json[2] md5=5caad3ad38d5 :: ["AI and human transcription in one account, plus captions, subtitles and legal  |
| rev | paid_num | 14.99 | 29.99 |
| reverso | website | md5=6be5bd31fa84 :: https://www.reverso.net | md5=f1236dda7c2c :: https://documents.reverso.net |
| reverso | vendor | md5=3bab71138ef3 :: Reverso-Softissimo | md5=40007c96a473 :: Reverso (Reverso-Softissimo) |
| reverso | tagline | md5=dd6183ae6ccb :: Translation, dictionary and grammar tools with AI rephrasing, in 26 languages, b | md5=42057434d27b :: A free translation, context dictionary, grammar checker and rephraser in 25 plus |
| reverso | use_cases | json[3] md5=617be01739a5 :: ["Translating documents between 26 languages", "Rephrasing sentences with AI", " | json[3] md5=d9cab30d699c :: ["Checking whether a phrase sounds natural by reading real example sentences in  |
| reverso | paid_pros | json[2] md5=2608b65ace2d :: ["Premium is $4.99 per month billed annually", "Removes ads and raises all limit | json[2] md5=cc065a23e318 :: ["Premium covers all four Reverso products (Translator, AI Writing Assistant, La |
| reverso | official_url | md5=d668e3820cbe :: https://www.reverso.net/premium | md5=bb4086cf69d4 :: https://documents.reverso.net/Pricing.aspx?origin=1&lang=en |
| reverso | free_cons | json[3] md5=b4c2f3f94cd5 :: ["Free document translation capped at 5,000 words a year", "Free rephrasing capp | json[3] md5=29c5dc73222f :: ["Free shows ads and has short per-request limits, with the exact free cap not s |
| reverso | paid_cons | json[1] md5=bd220688ef6f :: ["Monthly billing is $6.99 per month"] | json[1] md5=89d0b0dc3501 :: ["Premium is all or nothing, so a user who only wants more document words still  |
| reverso | category | md5=3c3153de46fb :: Chat & Writing | md5=6dd08874f835 :: Translation |
| reverso | free_detail | md5=56c2a1dac0c3 :: Free plan: the free online translator and dictionary work without an account; th | md5=87593a5189a6 :: Free basic translation and context lookup with no login and no account required, |
| reverso | comm_label | md5=efc4e745720d :: Not stated, the official pricing page does not state a commercial-use rule for t | md5=9be6b8c24123 :: Not stated, the official pricing page states no commercial-use rule for the free |
| reverso | paid_label | md5=10e1727b9d6a :: Premium $6.99/mo billed monthly · $4.99/mo billed annually ($59.88/yr) | md5=6c2af16dbf79 :: Premium 9.99 EUR/mo billed monthly · 6.49 EUR/mo billed annually |
| reverso | free_short | md5=e21d44024101 :: Free: translator and dictionary, 2,500 rephrase words a year, no card | md5=e9782fbf768a :: Free translation and context lookup, no account needed, ads and per-request caps |
| reverso | alternatives | json[3] md5=011467b2cbbd :: [{"category": "Chat & Writing", "name": "DeepL", "slug": "deepl"}, {"category":  | json[3] md5=165bead1098e :: [{"category": "Translation", "name": "DeepL", "slug": "deepl"}, {"category": "Tr |
| reverso | best_for | md5=5a8ac9f00367 :: People translating and rephrasing text in 26 languages who want contextual examp | md5=137ac0b3d389 :: Language learners, students and writers who need to check how a word or phrase i |
| reverso | catch_text | md5=63cf539344f2 :: The free allowance for document translation is only 5,000 words per year and rep | md5=6e67da78e45c :: The free tier is ad-supported and capped per request, and document translation i |
| reverso | free_pros | json[3] md5=144a8b5c8084 :: ["Free translator and dictionary work without an account", "26 languages with co | json[2] md5=e4c075416d77 :: ["Free translation, context dictionary, verb conjugation, synonyms and spell che |
| reverso | paid_num | 6.99 | 9.99 |
| routine | website | md5=0949a2f62323 :: https://www.routine.co | md5=c9e33b7e3891 :: https://routine.co |
| routine | vendor | md5=fe7f06d83295 :: Routine Inc. | md5=0eded4c20517 :: Routine |
| routine | tagline | md5=cf27809946fe :: Calendar-first planner that combines tasks, notes and meetings with AI capture a | md5=b4a935463a8e :: Planner that unifies calendar, tasks, notes and projects in one timeline, with A |
| routine | use_cases | json[3] md5=68be3f178947 :: ["Planning the day around calendar events", "Capturing tasks and notes with AI", | json[3] md5=4325311323e3 :: ["Planning the day in a single calendar and task timeline", "Capturing tasks, no |
| routine | paid_pros | json[2] md5=4c13a57d060c :: ["Starter is $8 per month billed annually", "Unlimited AI usage and more calenda | json[2] md5=4a944936d6d3 :: ["Personal adds time blocking, time boxing and 500 AI credits", "Professional ad |
| routine | official_url | md5=72810208e127 :: https://www.routine.co/pricing | md5=653d2e1e848b :: https://routine.co/pricing/ |
| routine | free_cons | json[2] md5=9bdf25eac3be :: ["Free AI usage lasts only 7 days", "Only 1 calendar connection on free"] | json[2] md5=8395da756cbc :: ["Only 250 AI credits and 3 integrations on Free", "No time blocking on Free"] |
| routine | paid_cons | json[1] md5=c5d3d88693a9 :: ["Monthly billing is $10 per month"] | json[2] md5=ec475555122a :: ["The most useful AI features sit on the $10 Professional plan, not Personal", " |
| routine | category | md5=7192d2868817 :: Productivity & Notes | md5=73015ecba0f4 :: Productivity |
| routine | free_detail | md5=6240bd07075d :: Free plan: unlimited tasks, notes and projects, 1 GB storage, 1 calendar connect | md5=16fbf882f6ea :: The Free plan is $0 forever and includes tasks, calendars and notes, the AI assi |
| routine | updates | json[0] md5=d75171398898 :: [] | json[1] md5=bfe7cd26d4a5 :: [{"change": "Routine: catchText changed from \"The official page lists Personal  |
| routine | comm_label | md5=efc4e745720d :: Not stated, the official pricing page does not state a commercial-use rule for t | md5=4c7b338b64ce :: Not stated, no commercial use restriction stated on the pricing page, verify in  |
| routine | paid_label | md5=2a0669952b31 :: Starter $10/mo billed monthly · $8/mo billed annually | md5=716d19e906fa :: Personal $5/mo |
| routine | free_short | md5=7e0920137473 :: Free: unlimited tasks and notes, 1 GB storage, 1 calendar, 7 days of AI | md5=28ad60f70125 :: Free forever, tasks, calendars, notes, 250 AI credits |
| routine | alternatives | json[3] md5=e668d3ac3208 :: [{"category": "Productivity & Notes", "name": "Motion", "slug": "motion"}, {"cat | json[3] md5=4bb87a7ef1d1 :: [{"category": "Productivity", "name": "Notion AI", "slug": "notion-ai"}, {"categ |
| routine | best_for | md5=14bb9985ccff :: People who plan their day around a calendar and want tasks, notes and meetings i | md5=2b4911b87420 :: People who want tasks, calendar and notes in one app |
| routine | catch_text | md5=390ebce8db47 :: Free AI usage lasts only 7 days, and the free plan allows only 1 calendar connec | md5=0a8f4e8484a1 :: Personal is listed at $5 per month, and Professional at $10 per month adds AI me |
| routine | free_pros | json[3] md5=a6e8eaa3eff9 :: ["Free plan has unlimited tasks, notes and projects", "Calendar-first planning w | json[2] md5=390a9860349b :: ["Generous free plan with AI assistant and offline mode", "Works on Mac, Windows |
| routine | paid_num | 10.0 | 5 |
| routine | last_checked | md5=e209b026374b :: 2026-11-30 | md5=e61ff09175b0 :: 2026-12-01 |
| runpod | vendor | md5=d6315eac665a :: RunPod, Inc. | md5=80f1efc556eb :: RunPod |
| runpod | tagline | md5=1dece6faf6e5 :: Cloud GPU platform for running AI models, training and inference with serverless | md5=f860d4a0b730 :: Rent cloud GPUs by the second for pods, serverless inference and clusters, with  |
| runpod | use_cases | json[3] md5=3df4c707a704 :: ["Running AI models on cloud GPUs", "Training machine learning models", "Serverl | json[3] md5=cc9e5acdc570 :: ["Rent an RTX 4090 for a weekend fine-tuning run", "Serve a model on a serverles |
| runpod | paid_pros | json[2] md5=18a0c59b6ce6 :: ["Pay-as-you-go scales with usage", "Serverless and pod options available"] | json[2] md5=10d49a22b476 :: ["Cheapest GPUs from $0.16 per hour on Community Cloud (secondary)", "Full GPU r |
| runpod | free_cons | json[2] md5=e66f431f9cdb :: ["$0.50 credit runs out fast on a real GPU", "No persistent storage on free"] | json[1] md5=f7b1939a9e17 :: ["No free tier or free credits, you pay from the first second"] |
| runpod | paid_cons | json[2] md5=1a7c09a5ad18 :: ["Costs add up fast on powerful GPUs", "No free tier beyond the sign-up credit"] | json[3] md5=acdb0dd3fc84 :: ["Storage is billed separately and stopped-pod volumes still cost $0.20 per GB p |
| runpod | free_detail | md5=cc6026b5445a :: Free tier: $0.50 in free credits on sign-up, plus pay-as-you-go GPU pods from $0 | md5=75be6139e0e6 :: No free tier and no free credits. A referral bonus is available only after signi |
| runpod | comm_label | md5=efc4e745720d :: Not stated, the official pricing page does not state a commercial-use rule for t | md5=95c5ea9e4c38 :: Not applicable, there is no free tier |
| runpod | paid_label | md5=94d1a91447ea :: Pay-as-you-go from $0.06/hr GPU pods | md5=3f83dc83e8fc :: Pay as you go, per second, no monthly fee · GPUs from $0.16/hr on Community Clou |
| runpod | free_short | md5=b72c6877b9a1 :: Free: $0.50 credits on sign-up, pay-as-you-go GPUs from $0.06/hr | md5=0ac3a27478bb :: No free tier and no free credits |
| runpod | alternatives | json[3] md5=fdbf89bff4e6 :: [{"category": "Developer APIs", "name": "Hugging Face", "slug": "hugging-face"}, | json[3] md5=a8eff6567c46 :: [{"category": "Developer APIs", "name": "Replicate", "slug": "replicate"}, {"cat |
| runpod | best_for | md5=1e31b74dddb0 :: Developers who need cheap GPU compute for AI models, training or inference | md5=7fcd90a25eee :: Developers and small teams who want cheap hourly GPUs for training, fine-tuning  |
| runpod | catch_text | md5=c815a98b13b5 :: The $0.50 sign-up credit runs out in hours on a real GPU, and the free tier has  | md5=39ca4bda1d41 :: There is no free tier at all, storage bills separately, a volume disk left on a  |
| runpod | free_pros | json[3] md5=c4b2ea1d2a8b :: ["No card needed to start", "Pay-as-you-go, no monthly fee", "GPUs from $0.06 pe | json[3] md5=7720894b7a2f :: ["Per-second billing with no monthly fee, contract or minimum", "Free ingress an |
| runpod | has_free | true | false |
| runpod | paid_num | 0.06 | 0 |
| scholarai | tagline | md5=49d3cb24a65d :: ChatGPT plugin and research assistant that searches peer-reviewed papers and cit | md5=96dd33db3146 :: AI research assistant that searches 200 million+ papers and answers questions wi |
| scholarai | use_cases | json[3] md5=537cd5ee8d3b :: ["Searching peer-reviewed papers", "Summarising research papers", "Chatting with | json[3] md5=75420f90dc2a :: ["Get a cited answer to a research question from the literature", "Search and su |
| scholarai | paid_pros | json[2] md5=41eeab6c8b68 :: ["Pro is $7.99 per month billed annually", "Unlimited searches and summaries on  | json[2] md5=f763fdebcfdf :: ["Basic at $9.99 a month is cheap for a research assistant", "Team plans with sh |
| scholarai | free_cons | json[2] md5=ac07a56ca2cd :: ["Only 10 searches a month on free", "No export or citation tools on free"] | json[2] md5=583dbaf4f74a :: ["Free credits never refill, so the free plan ends after 5 uses", "No annual bil |
| scholarai | paid_cons | json[1] md5=d475d00d538a :: ["Monthly billing is $9.99 per month"] | json[2] md5=15f46f291417 :: ["Basic allows only 50 credits a month and 3TB of uploads to Copilot", "One cred |
| scholarai | category | md5=047ebdd23085 :: Research & Knowledge | md5=f027f27d0d54 :: Research |
| scholarai | free_detail | md5=7f1cde31b941 :: Free plan: 10 searches per month, 5 paper summaries per month, and 1 chat sessio | md5=0b816697b816 :: Free plan at $0 with 5 one-time credits. The credits never refill, so this count |
| scholarai | comm_label | md5=efc4e745720d :: Not stated, the official pricing page does not state a commercial-use rule for t | md5=6a225084238a :: Not applicable, there is no free plan |
| scholarai | paid_label | md5=188ba62bc37e :: Pro $9.99/mo billed monthly · $7.99/mo billed annually | md5=213929fd7049 :: Basic $9.99/mo billed monthly |
| scholarai | free_short | md5=63eb63437669 :: Free: 10 searches, 5 summaries, 1 chat a month | md5=ae2142def723 :: 5 one-time credits, never refill (no standing free plan) |
| scholarai | alternatives | json[3] md5=51fea7923a67 :: [{"category": "Research & Knowledge", "name": "Elicit", "slug": "elicit"}, {"cat | json[3] md5=32da89dd1d83 :: [{"category": "Research", "name": "Elicit", "slug": "elicit"}, {"category": "Res |
| scholarai | best_for | md5=84bdf1304046 :: Students and researchers who want to search peer-reviewed papers and chat with t | md5=d754aa7c10bd :: Students and researchers who want quick cited answers from the literature withou |
| scholarai | catch_text | md5=6950b969e3da :: Free limits are very low (10 searches and 5 summaries a month), and the free pla | md5=acd339c557d1 :: The free allowance is 5 credits once and never refills, and Basic gives only 50  |
| scholarai | free_pros | json[3] md5=5ce5a49f2fb7 :: ["Free plan needs no card", "Searches peer-reviewed papers with citations", "Cha | json[3] md5=7a7362aa181f :: ["Free to try with 5 credits and no card stated", "200 million+ papers searchabl |
| scholarai | has_free | true | false |
| scinapse | vendor | md5=7bf9f056a14d :: Scinapse | md5=26925f622f87 :: Pluto Labs |
| scinapse | tagline | md5=ee3d0c30215a :: Academic search engine with AI summaries, citation tracking and paper recommenda | md5=b1e265d684a5 :: Academic search and analytics service that ranks papers by impact and tracks cit |
| scinapse | use_cases | json[3] md5=58ef805c2de4 :: ["Searching academic papers", "Getting AI summaries of papers", "Tracking citati | json[3] md5=e99a50bdc547 :: ["Search papers by keyword ranked by impact", "Track authors and journals with a |
| scinapse | paid_pros | json[2] md5=e347b97216a5 :: ["Pro is $7.99 per month billed annually", "Adds export, citation manager and te | json[2] md5=22ceda75af2a :: ["Basic adds real time citation analysis and advanced filters", "Pro adds networ |
| scinapse | free_cons | json[2] md5=a1545bd81ca0 :: ["No export or citation tools on free", "Free plan shows ads"] | json[2] md5=a41aefbb67ee :: ["No citation analysis or advanced filters on Free", "No AI mini reviews on Free |
| scinapse | paid_cons | json[1] md5=d475d00d538a :: ["Monthly billing is $9.99 per month"] | json[2] md5=370fdc615b7e :: ["Basic is annual only at $23 a month billed annually", "AI Smart Query is cappe |
| scinapse | category | md5=047ebdd23085 :: Research & Knowledge | md5=f027f27d0d54 :: Research |
| scinapse | free_detail | md5=d353f132b8e0 :: Free plan: unlimited searches, unlimited paper views, and AI summaries of papers | md5=8c6116051213 :: Free plan exists at $0 forever. It gives keyword based paper search driven by im |
| scinapse | comm_label | md5=efc4e745720d :: Not stated, the official pricing page does not state a commercial-use rule for t | md5=ab1fd831973a :: Not stated, the official pricing page does not state commercial use terms for th |
| scinapse | paid_label | md5=188ba62bc37e :: Pro $9.99/mo billed monthly · $7.99/mo billed annually | md5=5d3c7b5102e2 :: Basic $23/mo billed annually (annual only, no monthly billing price shown) |
| scinapse | free_short | md5=cde0f939aeb9 :: Free: unlimited searches and paper views, AI summaries | md5=994aeb0c99f3 :: Free at $0 forever, paper search, collections and citation export |
| scinapse | alternatives | json[3] md5=51fea7923a67 :: [{"category": "Research & Knowledge", "name": "Elicit", "slug": "elicit"}, {"cat | json[3] md5=f24b8e115ecb :: [{"category": "Research", "name": "SciSpace", "slug": "scispace"}, {"category":  |
| scinapse | best_for | md5=d955efe77e30 :: Students and researchers who want to search academic papers with AI summaries | md5=e18a75a939ae :: Researchers tracking papers and citations by impact |
| scinapse | catch_text | md5=079e3ea9e31f :: Free has no export, citation manager or team features, so researchers who need t | md5=395149750ba5 :: Basic is annual only at $23 a month billed annually, with no monthly billing pri |
| scinapse | free_pros | json[3] md5=0c1f59d08ee6 :: ["Free plan has unlimited searches and paper views", "AI summaries included free | json[2] md5=a2eb9bd7707c :: ["Free paper search ranked by impact", "Free collections, history and citation e |
| scinapse | paid_num | 9.99 | 23 |
| scisummary | tagline | md5=bfd63e439cb2 :: AI summariser for scientific papers that turns long articles into short, readabl | md5=13a09fee583c :: AI summaries and figure analysis for scientific papers, with chat over each pape |
| scisummary | use_cases | json[3] md5=443173d73c61 :: ["Summarising scientific papers quickly", "Getting the key findings from a long  | json[3] md5=9cadcd39446b :: ["Triage a reading list by summarizing each paper before deciding what to read i |
| scisummary | paid_pros | json[2] md5=f8ff83f66ed4 :: ["Pro is $4.99 per month billed annually", "Bulk summarising and more words on P | json[4] md5=c48563861d29 :: ["Structured summaries split by abstract, methods, results and conclusions", "AI |
| scisummary | official_url | md5=2320d31f61b4 :: https://scisummary.com/pricing | md5=6c1915182b1b :: https://scisummary.com/for-ai |
| scisummary | free_cons | json[2] md5=1872ce1381ad :: ["Only 10,000 words a month on free", "1 document at a time on free"] | json[2] md5=34b9b2803854 :: ["No permanent free plan, only a 7-day trial", "Trial is capped at 30,000 summar |
| scisummary | paid_cons | json[1] md5=bd220688ef6f :: ["Monthly billing is $6.99 per month"] | json[2] md5=f6c1e1d8bf88 :: ["Published prices disagree across the vendor's own pages, so the real checkout  |
| scisummary | category | md5=047ebdd23085 :: Research & Knowledge | md5=f027f27d0d54 :: Research |
| scisummary | free_detail | md5=e24c0f0a6505 :: Free plan: 10,000 words of summarising per month, 1 document at a time, and summ | md5=925af5248ff9 :: No permanent free plan, only a $0 7-day free trial: 30,000 words of summaries, 5 |
| scisummary | comm_label | md5=efc4e745720d :: Not stated, the official pricing page does not state a commercial-use rule for t | md5=e9410b3f5487 :: Not stated, no permanent free plan, so there is no free tier with a commercial-u |
| scisummary | paid_label | md5=13da0a1ab44c :: Pro $6.99/mo billed monthly · $4.99/mo billed annually | md5=98a437ae2ec7 :: Pro $15/mo billed monthly · $12.50/mo billed annually ($150/year) |
| scisummary | free_short | md5=8a876d5ce50a :: Free: 10,000 words a month, 1 document at a time, 3 summary formats | md5=dc25da9cb4c1 :: No free plan, 7-day trial only |
| scisummary | alternatives | json[3] md5=51fea7923a67 :: [{"category": "Research & Knowledge", "name": "Elicit", "slug": "elicit"}, {"cat | json[3] md5=786e9e025272 :: [{"category": "Research", "name": "Scholarcy", "slug": "scholarcy"}, {"category" |
| scisummary | best_for | md5=ee946ac10962 :: Students and researchers who want quick summaries of scientific papers | md5=9d548e97ae13 :: Researchers and students who need structured summaries of scientific papers fast |
| scisummary | catch_text | md5=926bdeca05b1 :: Free is capped at 10,000 words a month and 1 document at a time, so it is only e | md5=38d543d931cb :: No permanent free plan, only a 7-day capped trial, and vendor pages disagree on  |
| scisummary | free_pros | json[3] md5=39927dbe85ed :: ["Free plan needs no card", "Summaries in 3 formats", "10,000 words a month free | json[2] md5=08a69b081087 :: ["7-day trial includes 30,000 words of summaries, 5 AI-analyzed figures and 100  |
| scisummary | has_free | true | false |
| scisummary | paid_num | 6.99 | 15 |
| seaart-ai | vendor | md5=6e4113e2c13e :: SeaArt AI | md5=d93d523f5752 :: SeaArt, Inc |
| seaart-ai | tagline | md5=39254aa3108b :: AI image and video generator with models, LoRAs and community styles for anime,  | md5=5f7ac1b2b6ee :: AI image generator with community models, anime and realistic styles, and a dail |
| seaart-ai | use_cases | json[3] md5=13fef522076b :: ["Generating anime and illustration art", "Trying community LoRAs and styles", " | json[3] md5=10cba3ef696d :: ["Generate anime style illustrations", "Create character images for a story", "T |
| seaart-ai | paid_pros | json[2] md5=23ef879d93f3 :: ["Pro is $7.99 per month billed annually", "Unlimited image generation on Pro"] | json[2] md5=29fb8ce6e8b5 :: ["Beginner SVIP adds 4,000 Stamina a month and private generation", "Paid plans  |
| seaart-ai | official_url | md5=820ca2d7493a :: https://www.seaart.ai/pricing | md5=4f39a7a91841 :: https://www.seaart.ai/mall |
| seaart-ai | free_cons | json[3] md5=5903cb7f7131 :: ["Daily credits do not roll over", "Video generation needs a paid plan", "No com | json[2] md5=c93a211a8b5e :: ["Free generations are public, no private generation", "Stamina expires daily an |
| seaart-ai | paid_cons | json[1] md5=d475d00d538a :: ["Monthly billing is $9.99 per month"] | json[2] md5=fdf1e101a76d :: ["Prices exclude tax and are estimated prices subject to exchange rates", "Membe |
| seaart-ai | free_detail | md5=30c993b5c774 :: Free plan: 150 credits a day (refresh daily), image generation, and community mo | md5=aff69cdbc916 :: Free, 130 Stamina a day, about 21 image creations, per the Mall FAQ on the offic |
| seaart-ai | comm_label | md5=efc4e745720d :: Not stated, the official pricing page does not state a commercial-use rule for t | md5=f706bdef05fe :: Allowed, official FAQ says generated content belongs to you and commercial use i |
| seaart-ai | paid_label | md5=188ba62bc37e :: Pro $9.99/mo billed monthly · $7.99/mo billed annually | md5=d9b7b37ec638 :: Beginner SVIP $5.99/mo billed monthly |
| seaart-ai | free_short | md5=9e9a8b29288e :: Free: 150 credits a day, image generation, community models | md5=6d512ee67a02 :: Free, 130 Stamina a day, about 21 images |
| seaart-ai | alternatives | json[3] md5=dbb5b062572e :: [{"category": "Image & Design", "name": "Midjourney", "slug": "midjourney"}, {"c | json[3] md5=4f4b836f6315 :: [{"category": "Image & Design", "name": "Craiyon", "slug": "craiyon"}, {"categor |
| seaart-ai | best_for | md5=bd294b7b6d8e :: People generating anime, illustration and realistic AI art with community models | md5=4d45c6b0faa3 :: Anime and stylised image generation on a daily free allowance |
| seaart-ai | catch_text | md5=842465f0a82b :: Free credits are daily and do not roll over, video generation needs a paid plan, | md5=b765757a73e0 :: SeaArt's own page contradicts itself on Stamina figures: the FAQ also says free  |
| seaart-ai | free_pros | json[3] md5=628152c7560f :: ["150 free credits every day", "Community models and LoRAs included", "No card n | json[2] md5=313cd49ee3e2 :: ["130 Stamina a day is enough for about 21 images", "Credits work across image a |
| seaart-ai | comm_status | md5=6ec66e124fb9 :: na | md5=a6105c0a611b :: yes |
| seaart-ai | paid_num | 9.99 | 5.99 |
| seo-ai | vendor | md5=b0388105a399 :: SEO.ai | md5=d8063132a0c9 :: Ninety ApS |
| seo-ai | tagline | md5=1ce34723eb48 :: AI SEO platform that writes and optimises content, tracks keywords and finds int | md5=2d2498327196 :: AI SEO agent that writes, publishes and builds backlinks for a website. |
| seo-ai | use_cases | json[3] md5=8800b187fb80 :: ["Writing SEO articles with AI", "Tracking keyword rankings", "Finding internal  | json[3] md5=5f801e4e73c4 :: ["Run AI SEO for a single website hands off", "Publish algorithm aligned pages a |
| seo-ai | paid_pros | json[2] md5=4e4b4c867923 :: ["Starter is $39 per month billed annually", "Unlimited projects and more articl | json[2] md5=8eb3d475dfaf :: ["Agent works 24/7 with content, backlinks and Google Ads", "Connects to WordPre |
| seo-ai | free_cons | json[2] md5=3324160362a4 :: ["Only 1 project on free", "First paid plan is $49 per month billed monthly"] | json[2] md5=b85a68612f28 :: ["No free plan for ongoing use", "Trial length is only 7 days"] |
| seo-ai | paid_cons | json[2] md5=bee465eb1797 :: ["Monthly billing is $49 per month", "No cheap paid step up from free"] | json[2] md5=a6ae7d645301 :: ["$149 a month for a single site is high for small sites", "Prices exclude VAT,  |
| seo-ai | free_detail | md5=62a6c519736a :: Free plan: 1 project, 10 AI-generated articles per month, 10 keyword tracking sl | md5=f451b12a63c6 :: No free plan. The official pricing page offers a 7 day trial, with no free tier  |
| seo-ai | comm_label | md5=efc4e745720d :: Not stated, the official pricing page does not state a commercial-use rule for t | md5=39b291751a1e :: Not applicable, no free plan; commercial use only on a paid plan |
| seo-ai | paid_label | md5=b68adb50eafe :: Starter $49/mo billed monthly · $39/mo billed annually | md5=df9fd9148108 :: Single Site $149/mo |
| seo-ai | free_short | md5=1d167bc9790e :: Free: 1 project, 10 AI articles a month, 10 keyword slots | md5=dc25da9cb4c1 :: No free plan, 7-day trial only |
| seo-ai | alternatives | json[3] md5=96bc1d87c9ba :: [{"category": "Marketing & SEO", "name": "Surfer SEO", "slug": "surfer-seo"}, {" | json[3] md5=4b85d9541366 :: [{"category": "Marketing & SEO", "name": "Surfer SEO", "slug": "surfer-seo"}, {" |
| seo-ai | name | md5=a94745b00e5e :: SEO AI | md5=b0388105a399 :: SEO.ai |
| seo-ai | best_for | md5=329afb96654c :: Small businesses and bloggers who want AI-written SEO content and keyword tracki | md5=df160f26b0ef :: Site owners wanting a managed AI SEO agent |
| seo-ai | catch_text | md5=b788e740dca3 :: Free is limited to 1 project and 10 articles a month, and the first paid plan ju | md5=e259e6e4e487 :: Single Site covers only one website in one language, and all prices exclude VAT, |
| seo-ai | free_pros | json[3] md5=9735c11fe9ec :: ["Free plan needs no card", "AI article writing and keyword tracking included",  | json[1] md5=41f2c197f57e :: ["7 day trial to test the agent"] |
| seo-ai | has_free | true | false |
| seo-ai | paid_num | 49.0 | 149 |
| seo-writing-ai | tagline | md5=d7b38df0e982 :: AI writer that generates SEO-optimised blog posts and articles with images, in o | md5=e2bfdf1c312a :: Reads Google first, then writes, links and publishes SEO articles on a schedule, |
| seo-writing-ai | use_cases | json[3] md5=0517a7cb154e :: ["Writing SEO blog posts from a keyword", "Generating articles with AI images",  | json[3] md5=608e7823521f :: ["Fill a new blog with 50 keyword-targeted articles a month on autopilot", "Keep |
| seo-writing-ai | paid_pros | json[2] md5=e2e9c92e03c7 :: ["Starter is $12 per month billed annually", "25 articles a month on Starter"] | json[2] md5=392c7e4cdd8c :: ["Publishes by itself through a WordPress plugin or Shopify app, up to 100 artic |
| seo-writing-ai | free_cons | json[2] md5=da9018eb432f :: ["Only 1 article a month on free", "No bulk generation or API on free"] | json[2] md5=235654054fc8 :: ["Free articles never refill, so ongoing use always needs a paid plan", "Auto-pu |
| seo-writing-ai | paid_cons | json[1] md5=f08a1ce906d8 :: ["Monthly billing is $14 per month"] | json[2] md5=8ca1d7e52e0f :: ["Starter allows only 1 brand voice and 50 articles a month", "Prices are in US  |
| seo-writing-ai | category | md5=169fa5befa07 :: Marketing & SEO | md5=3c3153de46fb :: Chat & Writing |
| seo-writing-ai | free_detail | md5=4ab51a38378e :: Free plan: 1 article per month (up to 5,000 words), with AI images, and no card  | md5=0e29dc74fd5e :: 3 articles once, no credit card required. The 3 free articles never refill, so t |
| seo-writing-ai | comm_label | md5=efc4e745720d :: Not stated, the official pricing page does not state a commercial-use rule for t | md5=fdbee8a0a863 :: Not stated, the official pricing page states no commercial-use rule for the free |
| seo-writing-ai | paid_label | md5=83df92d7e580 :: Starter $14/mo billed monthly · $12/mo billed annually | md5=c8bd8bf55dbe :: Starter $19/mo billed monthly · $14/mo billed yearly ($168/year) |
| seo-writing-ai | free_short | md5=61cc49bc1ae6 :: Free: 1 article a month (up to 5,000 words), AI images included | md5=ef8c4b05fcf1 :: 3 articles once, never refills (no standing free plan) |
| seo-writing-ai | alternatives | json[3] md5=fb0f93775bfd :: [{"category": "Marketing & SEO", "name": "Jasper", "slug": "jasper"}, {"category | json[3] md5=70bb0620a8cd :: [{"category": "Marketing & SEO", "name": "Koala AI", "slug": "koala-ai"}, {"cate |
| seo-writing-ai | best_for | md5=fe80983c1b8a :: Bloggers and small businesses who want one SEO article a month written by AI | md5=1c93ea14093a :: Bloggers and small SEO teams who want a blog that writes and publishes itself fr |
| seo-writing-ai | catch_text | md5=cedc4df14c79 :: Free gives only 1 article a month, and the free plan has no bulk generation, no  | md5=818aee981cc6 :: The free offer is 3 articles once and never refills, and Starter covers only 1 b |
| seo-writing-ai | free_pros | json[3] md5=db0559d9786a :: ["Free plan needs no card", "1 article a month up to 5,000 words", "AI images in | json[3] md5=801c0395b35c :: ["Starts free with 3 articles and no credit card", "Reads Google results, AI ans |
| seo-writing-ai | has_free | true | false |
| seo-writing-ai | paid_num | 14.0 | 19 |
| serpstat | tagline | md5=ffe91c052b9e :: All-in-one SEO platform for keyword research, competitor analysis, rank tracking | md5=2d722361ac31 :: All-in-one SEO suite for keyword research, competitor analysis, rank tracking, s |
| serpstat | use_cases | json[3] md5=65f635874264 :: ["Keyword research for SEO", "Competitor analysis", "Rank tracking and site audi | json[3] md5=3c10e3996ee0 :: ["Research keywords and check search volume and difficulty for a client site", " |
| serpstat | paid_pros | json[2] md5=c03981f5b9c8 :: ["Lite is $49 per month billed annually", "More projects and searches on paid pl | json[4] md5=3b6f6c35563e :: ["Individual at $50 per month billed annually includes 100 searches a day, 5 pro |
| serpstat | official_url | md5=ce2a9a834e81 :: https://serpstat.com/pricing | md5=470d412db4b3 :: https://serpstat.com/page/pricing-plans/ |
| serpstat | free_cons | json[2] md5=1d8ce2356eb4 :: ["Only 10 searches a day on free", "First paid plan is $59 per month billed mont | json[2] md5=48a1a49d0775 :: ["No permanent free plan, only a 7-day trial, so there is no $0 way to keep usin |
| serpstat | paid_cons | json[2] md5=8003bd3b1e26 :: ["Monthly billing is $59 per month", "No cheap paid step up"] | json[2] md5=e31847c0bef0 :: ["Individual has no API, no AI tools and no AI Visibility checks", "Payments are |
| serpstat | free_detail | md5=6b4c8672bd20 :: Free plan: 10 keyword searches per day, 10 domain analyses per day, and 1 projec | md5=459dc8266785 :: No permanent free plan. Free access is a 7-day free trial of the Individual or T |
| serpstat | comm_label | md5=efc4e745720d :: Not stated, the official pricing page does not state a commercial-use rule for t | md5=d681f3b61a71 :: Not applicable, there is no free plan; the trial is for evaluation and takes a c |
| serpstat | paid_label | md5=8ad2ec658981 :: Lite $59/mo billed monthly · $49/mo billed annually | md5=ea81a46e4575 :: Individual $69/mo billed monthly · $50/mo billed annually |
| serpstat | free_short | md5=1c260942b6d1 :: Free: 10 keyword searches and 10 domain analyses a day, 1 project | md5=145a92475f07 :: No free plan, 7-day trial only (card required) |
| serpstat | alternatives | json[3] md5=41594ccb771c :: [{"category": "Marketing & SEO", "name": "SEMrush", "slug": "semrush"}, {"catego | json[3] md5=cc7112d6574a :: [{"category": "Marketing & SEO", "name": "Semrush", "slug": "semrush"}, {"catego |
| serpstat | best_for | md5=53f01a71ad99 :: SEO professionals and agencies who need keyword research and competitor analysis | md5=15fd1e6bcccd :: Freelancers and small agencies who want keyword, rank tracking, audit and backli |
| serpstat | catch_text | md5=daa5aeb2ce56 :: Free limits are low (10 searches a day), and the first paid plan is $59 per mont | md5=a66c94286aa9 :: Only 7 days to evaluate, the trial needs a card and auto-renews (a $1 verificati |
| serpstat | free_pros | json[3] md5=3f85c82e24ce :: ["Free plan needs no card", "Keyword research and competitor analysis included", | json[1] md5=9a6ab43d54df :: ["A 7-day trial of the Individual or Team plan is the only free access"] |
| serpstat | has_free | true | false |
| serpstat | paid_num | 59.0 | 69 |
| serpstat | card_required | false | true |
| skedpal | website | md5=49cde05a4ec4 :: https://www.skedpal.com | md5=bd7d36f23011 :: https://skedpal.com |
| skedpal | tagline | md5=90863402d9d2 :: Smart calendar that automatically schedules tasks around meetings and priorities | md5=8ebc15009ba3 :: An AI time blocking app that turns a to do list into a dynamic calendar schedule |
| skedpal | use_cases | json[3] md5=6d95790c3b8a :: ["Automatically scheduling tasks", "Planning around meetings", "Prioritising wor | json[3] md5=8d2b8481eeb3 :: ["Turn a long to do list into a realistic time blocked day around existing meeti |
| skedpal | paid_pros | json[2] md5=37bf0d8d3461 :: ["Pro is $7.95 per month billed annually", "Unlimited scheduling on Pro"] | json[2] md5=f24308f304d6 :: ["14-day trial of any plan with every feature and no card required", "Simple two |
| skedpal | official_url | md5=29fee2cfd1ee :: https://www.skedpal.com/pricing | md5=81d2983fd25b :: https://skedpal.com/pricing |
| skedpal | free_cons | json[2] md5=4f087b455786 :: ["No permanent free plan", "Only a 14-day trial"] | json[2] md5=11ebfca8bcc1 :: ["No free plan, so after the 14-day trial it is pay or leave", "Core is capped a |
| skedpal | paid_cons | json[1] md5=25ea4ffff0eb :: ["Monthly billing is $9.95 per month"] | json[2] md5=b84cd2fdedea :: ["No team collaboration features, so it is built for individuals rather than sha |
| skedpal | category | md5=7192d2868817 :: Productivity & Notes | md5=73015ecba0f4 :: Productivity |
| skedpal | free_detail | md5=cd7d44e58290 :: Free trial: 14 days of the full Pro plan, no card needed. There is no permanent  | md5=c92feac35ebb :: No free plan. Only a 14-day free trial of any plan, no credit card required to s |
| skedpal | comm_label | md5=efc4e745720d :: Not stated, the official pricing page does not state a commercial-use rule for t | md5=f1476d0fefe8 :: Not applicable, there is no free plan (trial only) |
| skedpal | paid_label | md5=2ef221db93cb :: Pro $9.95/mo billed monthly · $7.95/mo billed annually | md5=942fe1f922a0 :: Core $9.95/mo billed annually · $14.95/mo billed monthly (secondary-confirmed) |
| skedpal | free_short | md5=1f36d51a714b :: Free trial: 14 days of Pro, no card, no permanent free plan | md5=207233111441 :: No free plan, 14-day trial (no card) |
| skedpal | alternatives | json[3] md5=6e318ad7cdc4 :: [{"category": "Productivity & Notes", "name": "Motion", "slug": "motion"}, {"cat | json[3] md5=bac3d1fbde93 :: [{"category": "Productivity", "name": "Motion", "slug": "motion"}, {"category":  |
| skedpal | best_for | md5=86c454073be8 :: People who want their calendar to automatically schedule tasks around meetings | md5=fc566846d48a :: Solo professionals and freelancers who want their to do list auto scheduled into |
| skedpal | catch_text | md5=dbca536332d9 :: There is no permanent free plan, only a 14-day trial, and the paid plan is $9.95 | md5=8e463d0d36e9 :: Core syncs only one calendar account and schedules only 21 days ahead, so unlimi |
| skedpal | free_pros | json[3] md5=4651413e8030 :: ["14-day trial needs no card", "Automatically schedules tasks around meetings",  | json[3] md5=6fcdd8199d51 :: ["AI scheduling builds a time blocked day from task priorities, availability and |
| slidebean | tagline | md5=2959e0fcf6f2 :: AI pitch deck builder that designs slides from your content, aimed at startups r | md5=857484a3a329 :: AI pitch deck builder with templates, investor tools and financial modeling. |
| slidebean | use_cases | json[3] md5=98c499ad7219 :: ["Building a pitch deck for investors", "Designing slides from content", "Creati | json[3] md5=29f77c1c2f39 :: ["Build a startup pitch deck from a prompt", "Track views when sharing a deck wi |
| slidebean | paid_pros | json[2] md5=3c482413e4ea :: ["Starter is $8 per month billed annually", "Unlimited presentations on Starter" | json[2] md5=ab708d282d1f :: ["Unlimited AI pitch deck builder and 100+ startup templates", "Includes Investo |
| slidebean | official_url | md5=4cd5acde2e66 :: https://slidebean.com/pricing | md5=54ab7ec45060 :: https://slidebean.com/upgrade |
| slidebean | free_cons | json[2] md5=c112fc334b2e :: ["Only 1 presentation and 10 slides on free", "No PowerPoint export on free"] | json[2] md5=3c1f3ac0bd9e :: ["No free plan listed on the current official page", "No free way to share or do |
| slidebean | paid_cons | json[1] md5=6cfa4f8a1b30 :: ["Monthly billing is $12 per month"] | json[2] md5=5bfb5b65943a :: ["Plus at $99 per month and Pro at $199 per month are steep for guidance feature |
| slidebean | free_detail | md5=f67fc5d6f1a1 :: Free plan: 1 presentation, 10 slides, and basic templates. No card needed for th | md5=3ac12c710a47 :: No free plan is listed on the current official pricing page, crawled 30 Nov 2026 |
| slidebean | comm_label | md5=efc4e745720d :: Not stated, the official pricing page does not state a commercial-use rule for t | md5=1dcaf39ef18a :: Not applicable, no free plan; commercial use requires a paid plan |
| slidebean | paid_label | md5=56ae91062fc3 :: Starter $12/mo billed monthly · $8/mo billed annually | md5=f0ec42e9a2cd :: Starter $10/mo billed monthly |
| slidebean | free_short | md5=2e1de8e60f3c :: Free: 1 presentation, 10 slides, basic templates | md5=19975990105a :: No free plan listed on the official pricing page |
| slidebean | alternatives | json[3] md5=c7578c4f9537 :: [{"category": "Presentations", "name": "Gamma", "slug": "gamma"}, {"category": " | json[3] md5=9ae7ab004409 :: [{"category": "Presentations", "name": "Gamma", "slug": "gamma"}, {"category": " |
| slidebean | best_for | md5=85e68243906b :: Startup founders who need a pitch deck for fundraising | md5=f6bb3966ff0a :: Founders building a pitch deck |
| slidebean | catch_text | md5=1a0618ea2ca1 :: Free allows only 1 presentation with 10 slides, and the free plan has no export  | md5=1f2e91aa2d3c :: The current official price is $10 per month billed monthly, which differs from e |
| slidebean | free_pros | json[3] md5=4921095ca79f :: ["Free plan needs no card", "AI designs slides from your content", "Templates fo | json[0] md5=d75171398898 :: [] |
| slidebean | has_free | true | false |
| slidebean | paid_num | 12.0 | 10 |
| slidespeak | vendor | md5=867c7bb67f33 :: Slidespeak | md5=bdf557d37e37 :: SlideSpeak |
| slidespeak | tagline | md5=92f41c3a505c :: AI presentation maker that turns documents and prompts into PowerPoint decks, wi | md5=4ec6049c9b8e :: Turn PDFs, Word files, Excel sheets, text or an idea into an editable PowerPoint |
| slidespeak | use_cases | json[3] md5=4893f3c830ff :: ["Turning a document into a PowerPoint deck", "Making a quick presentation from  | json[3] md5=7ba9f319f69d :: ["A founder turning an investor update document into a slide deck", "A consultan |
| slidespeak | paid_pros | json[2] md5=b641997ba5d4 :: ["Pro is $8 per month billed annually", "Unlimited presentations on Pro"] | json[1] md5=5a6de6d831e1 :: ["Exports native editable PowerPoint files you can keep working on"] |
| slidespeak | free_cons | json[2] md5=4b42fb4ee4cc :: ["Only 2 presentations a month on free", "No AI chat with slides on free"] | json[3] md5=228189369158 :: ["Free plan is a one-time taste, not a usable ongoing tier, since credits do not |
| slidespeak | paid_cons | json[1] md5=6cfa4f8a1b30 :: ["Monthly billing is $12 per month"] | json[2] md5=4a44e0f952ce :: ["Premium is pricey for casual use at $29 per month for about 27 presentations", |
| slidespeak | free_detail | md5=6db62c783496 :: Free plan: 2 presentations per month, 10 slides each, and basic templates. No ca | md5=b863a2bdfce6 :: $0 free forever with 100 one-time sign-up credits (about 3 presentations), a 50  |
| slidespeak | comm_label | md5=efc4e745720d :: Not stated, the official pricing page does not state a commercial-use rule for t | md5=45a6dfac48ac :: Not stated, the official pricing page states no commercial-use rule for the free |
| slidespeak | paid_label | md5=d7a9b5e8b789 :: Pro $12/mo billed monthly · $8/mo billed annually | md5=b1bf4e460d8d :: Premium $29/mo |
| slidespeak | free_short | md5=27f5039e529f :: Free: 2 presentations a month, 10 slides each | md5=245f3203b2ca :: No standing free plan: 100 one-time credits only (about 3 decks) |
| slidespeak | alternatives | json[3] md5=c7578c4f9537 :: [{"category": "Presentations", "name": "Gamma", "slug": "gamma"}, {"category": " | json[3] md5=9261f5e16228 :: [{"category": "Presentations", "name": "Gamma", "slug": "gamma"}, {"category": " |
| slidespeak | name | md5=867c7bb67f33 :: Slidespeak | md5=bdf557d37e37 :: SlideSpeak |
| slidespeak | best_for | md5=873c74d27133 :: People who turn documents into PowerPoint decks quickly | md5=6ab6fcfb8301 :: Consultants and founders who regularly turn existing documents into decks and ne |
| slidespeak | catch_text | md5=9fe7c38fc1d1 :: Free is capped at 2 presentations a month with 10 slides each, and the free plan | md5=17138a1e1e69 :: Free credits never renew, so after about 3 presentations you must pay or buy one |
| slidespeak | free_pros | json[3] md5=f303d6b29ca7 :: ["Free plan needs no card", "Turns documents into decks", "2 presentations a mon | json[3] md5=d40a56eb54b1 :: ["Converts real documents (PDF, Word, Excel) into structured decks, not just pro |
| slidespeak | has_free | true | false |
| slidespeak | paid_num | 12.0 | 29 |
| snappa | tagline | md5=14468ec0054c :: Quick graphic design tool for social media images, ads and blog graphics, with t | md5=7be95acc9f91 :: AI graphic design tool that turns a single prompt into social, ad, and blog grap |
| snappa | use_cases | json[3] md5=94d551eb818e :: ["Social media graphics", "Blog header images", "Ad creatives"] | json[3] md5=550915c410d4 :: ["Blog header images", "Facebook ad creatives", "Quick social media graphics"] |
| snappa | paid_pros | json[2] md5=0a6e15bfe78e :: ["Pro is $10 per month billed annually", "Unlimited downloads on Pro"] | json[2] md5=b042288d8803 :: ["Fast prompt-to-graphic workflow, no design skills needed", "Extra credit packs |
| snappa | free_cons | json[2] md5=cf7850635859 :: ["Only 3 downloads a month on free", "No background remover on free"] | json[3] md5=d5f045e23559 :: ["Only 10 free credits a month", "Card required just to start free", "Monthly cr |
| snappa | paid_cons | json[1] md5=63f7c61fe4d2 :: ["Monthly billing is $15 per month"] | json[1] md5=fba80b368661 :: ["Pro is annual billing only, no monthly option stated"] |
| snappa | free_detail | md5=3053d6469139 :: Free plan: 3 downloads per month, 5,000+ templates, and 3,000,000+ stock photos  | md5=6509a5135244 :: $0/month, 10 credits every month, every feature included, commercial use include |
| snappa | comm_label | md5=efc4e745720d :: Not stated, the official pricing page does not state a commercial-use rule for t | md5=dad34d976963 :: Yes, commercial use is included on every plan, including free |
| snappa | paid_label | md5=c75ac961009d :: Pro $15/mo billed monthly · $10/mo billed annually | md5=ab71c6ba2b0a :: Pro $10/mo ($120 billed yearly) |
| snappa | free_short | md5=76fd8cd798dd :: Free: 3 downloads a month, 5,000+ templates, stock photos | md5=fdc0663760f0 :: $0: 10 credits a month, every feature, commercial use included |
| snappa | alternatives | json[3] md5=5050168ffec8 :: [{"category": "Image & Design", "name": "Canva AI", "slug": "canva"}, {"category | json[3] md5=dde00adea34d :: [{"category": "Image & Design", "name": "Canva AI", "slug": "canva"}, {"category |
| snappa | best_for | md5=7a2ccb00d2c0 :: Small businesses and bloggers who need quick social media graphics | md5=86bbef5973ea :: Bloggers and small teams making social graphics fast from a prompt |
| snappa | catch_text | md5=48222238be0b :: Free allows only 3 downloads a month, so it runs out fast, and the free plan has | md5=7335484c548e :: Free gives only 10 images a month, credits do not roll over, and even the free p |
| snappa | free_pros | json[3] md5=df74134df11f :: ["Free plan needs no card", "5,000+ templates and millions of stock photos", "3  | json[3] md5=9c7942d4ec65 :: ["Every feature included on the free plan", "Commercial use allowed on every pla |
| snappa | comm_status | md5=6ec66e124fb9 :: na | md5=a6105c0a611b :: yes |
| snappa | paid_num | 15.0 | 10 |
| snappa | card_required | false | true |
| sourcely | website | md5=7307dee04702 :: https://www.sourcely.net | md5=148537ce4e28 :: https://sourcely.net |
| sourcely | tagline | md5=2226e21fca9a :: AI research tool that finds credible sources and citations for essays and papers | md5=8cabf3234124 :: Paste your essay or paper and get credible academic sources, summaries and citat |
| sourcely | use_cases | json[3] md5=2f43226d04f1 :: ["Finding sources for an essay", "Getting citations for a paper", "Researching a | json[3] md5=15179c1b182f :: ["Find credible sources for a university essay from a pasted paragraph", "Get a  |
| sourcely | paid_pros | json[2] md5=7bccf13c6cea :: ["Pro is $4.99 per month billed annually", "Unlimited searches on Pro"] | json[3] md5=13b8896fb1cd :: ["Exports citations in APA, MLA, Chicago, Harvard, Vancouver and IEEE", "Exports |
| sourcely | official_url | md5=63a221c37eee :: https://www.sourcely.net/pricing | md5=62a792689498 :: https://sourcely.net/pricing |
| sourcely | free_cons | json[2] md5=02cc9a83e6fa :: ["Only 1 search a day on free", "1 source per search on free"] | json[2] md5=985bc1bce267 :: ["Free allowance is only 300 characters, too small for a full essay", "Free vers |
| sourcely | paid_cons | json[1] md5=d475d00d538a :: ["Monthly billing is $9.99 per month"] | json[2] md5=5a17f8b9f717 :: ["Paid plan feature details beyond the headline price are not shown on the prici |
| sourcely | category | md5=047ebdd23085 :: Research & Knowledge | md5=f027f27d0d54 :: Research |
| sourcely | free_detail | md5=31aa06ad6747 :: Free plan: 1 search per day, 1 source per search, and basic citation tools. No c | md5=3f9d0338a35e :: Free use lets you explore all features with up to 300 characters included, no co |
| sourcely | comm_label | md5=efc4e745720d :: Not stated, the official pricing page does not state a commercial-use rule for t | md5=ce464a1b8269 :: Not stated, the official pricing page states no commercial-use rule for the free |
| sourcely | paid_label | md5=aeb850e05104 :: Pro $9.99/mo billed monthly · $4.99/mo billed annually | md5=6eac52769ff7 :: $17/mo billed monthly · $9/mo billed annually (save 50%) |
| sourcely | free_short | md5=2ddb9e7eb9bd :: Free: 1 search a day, 1 source per search | md5=827832989d7e :: Free: explore all features with up to 300 characters, English sources only |
| sourcely | alternatives | json[3] md5=51fea7923a67 :: [{"category": "Research & Knowledge", "name": "Elicit", "slug": "elicit"}, {"cat | json[3] md5=32da89dd1d83 :: [{"category": "Research", "name": "Elicit", "slug": "elicit"}, {"category": "Res |
| sourcely | best_for | md5=84f883e5dd50 :: Students who need credible sources and citations for essays | md5=77030ccdd732 :: Students who need credible, cited sources for an essay or paper fast, with summa |
| sourcely | catch_text | md5=459ad9b6bccd :: Free is limited to 1 search a day with 1 source per search, so it is barely usab | md5=574f0ca1167b :: The free allowance is only 300 characters, so one real essay paste needs a paid  |
| sourcely | free_pros | json[3] md5=4696432d6749 :: ["Free plan needs no card", "Finds credible sources with citations", "1 search a | json[2] md5=a9cb793fb90e :: ["Finds real peer-reviewed sources from your own text, not just keywords", "Ever |
| sourcely | paid_num | 9.99 | 17 |
| sourcery | vendor | md5=26eda61c9cd7 :: Sourcery AI | md5=922ac6fc30a9 :: Sourcery |
| sourcery | tagline | md5=f8d7013cca77 :: AI code reviewer that automatically reviews pull requests and suggests refactors | md5=7387f7b8bed5 :: AI code review and refactoring specialist for pull requests, strongest on Python |
| sourcery | use_cases | json[3] md5=af9ab8879bcd :: ["Reviewing pull requests with AI", "Suggesting refactors and fixes", "Improving | json[3] md5=98646fe28ed2 :: ["Review pull requests on an open-source Python project for free", "Get idiomati |
| sourcery | paid_pros | json[2] md5=fcea76320b5c :: ["Team is $19 per month billed annually", "Unlimited reviews on paid plans"] | json[3] md5=5cc67301e5a7 :: ["Pro is among the cheapest AI review tools at $12 per developer per month bille |
| sourcery | free_cons | json[2] md5=335e39b77cec :: ["Only 1 repository on free", "First paid plan is $24 per month billed monthly"] | json[1] md5=5448212a21cc :: ["Free plan is public repos only, private repos need a paid plan"] |
| sourcery | paid_cons | json[2] md5=40de90ff1b1f :: ["Monthly billing is $24 per month", "No cheap paid step up"] | json[3] md5=e974cd0e6288 :: ["Security scanning, analytics and 3x rate limits need the Team plan at $24 to $ |
| sourcery | category | md5=07467030c957 :: Developer APIs | md5=974d3fd55759 :: Developer Tools |
| sourcery | free_detail | md5=1f55e74d0187 :: Free plan: 1 repository, 5 pull request reviews per month, and basic code review | md5=9844fc25bf4e :: Free forever for public repos on GitHub or GitLab, with AI reviews, PR summaries |
| sourcery | comm_label | md5=efc4e745720d :: Not stated, the official pricing page does not state a commercial-use rule for t | md5=08cdfb9a32ea :: Yes, on public repos (the free plan covers public repos only) |
| sourcery | paid_label | md5=2012af784de6 :: Team $24/mo billed monthly · $19/mo billed annually | md5=b34902fd77c4 :: Pro $15/dev/mo · $12/dev/mo billed annually |
| sourcery | free_short | md5=57d3e247a8c9 :: Free: 1 repo, 5 PR reviews a month | md5=099ed754d914 :: Free forever for public repos: AI reviews and security checks |
| sourcery | alternatives | json[3] md5=7f79f23c4985 :: [{"category": "Developer APIs", "name": "GitHub Copilot", "slug": "github-copilo | json[3] md5=0810a9cb2015 :: [{"category": "Developer Tools", "name": "CodeRabbit", "slug": "coderabbit"}, {" |
| sourcery | best_for | md5=7d950f32b6d2 :: Developers who want AI code review on pull requests | md5=880868088a9f :: Python-heavy teams and open-source maintainers who want affordable AI PR review  |
| sourcery | catch_text | md5=4b91e380c383 :: Free is limited to 1 repository and 5 pull request reviews a month, and the firs | md5=9cbcc889cb8e :: The free plan covers public repos only, so any private code needs Pro at $12 to  |
| sourcery | free_pros | json[3] md5=15132deb24a2 :: ["Free plan needs no card", "AI reviews pull requests automatically", "5 reviews | json[2] md5=e339c9f18d9e :: ["Free forever for public repos with full AI reviews and security checks", "Refa |
| sourcery | comm_status | md5=6ec66e124fb9 :: na | md5=a6105c0a611b :: yes |
| sourcery | paid_num | 24.0 | 15 |
| tavily | last_checked | md5=e61ff09175b0 :: 2026-12-01 | md5=a317d37c68d2 :: 2026-11-29 |

## 6. Newer-date conflicts (Section 4 of the brief)

Two rows carried a newer `last_checked` in Supabase than in the local catalog: slidesai (Supabase 2026-12-01 vs local 2026-11-29, corrected in the 04_c batch before this task) and tavily (Supabase 2026-12-01 vs local 2026-11-29, corrected in this task). Neither timestamp was taken at face value. The evidence:

- The 1 Dec monthly refresh left no trace on tavily or slidesai in the local catalog (both last_checked 2026-11-29, 0 updates). The local catalog was synced from the artifact on 2 Dec, after the refresh, so a genuine 1 Dec re-verification would appear there.
- The seed files say 2026-11-29 for both rows.
- The seeding channel is proven to corrupt `last_checked` in both directions (10 rows differ, in both directions across the 33), so a newer timestamp in Supabase is not evidence of a newer verification.
- Conclusion: the Supabase 2026-12-01 timestamps are feeding corruption, not genuine re-verification. Correcting tavily to 2026-11-29 and slidesai to 2026-11-29 is evidence-supported. No legitimate newer information was lost. No conflict was left BLOCKED.

Routine is the one row where the local catalog is genuinely newer: its local `updates` array holds a 2026-12-01 entry recording a catchText correction, and its last_checked was corrected from 2026-11-30 to 2026-12-01 with that update history preserved intact.

## 7. Corrections applied (Section 5 of the brief)

Correction SQL was generated from `field_diff_23.json` (every SET value from the diff's proposed corrected value, equal to the verified local value; nothing invented) as three files in the backup directory:

- `corr_singles.sql`: 3 rows, 3 fields (litmaps, make, tavily).
- `corr_08b.sql`: 10 rows, 161 fields (renderforest, replika, researchpal, rev, reverso, routine, runpod, scholarai, scinapse, scisummary).
- `corr_08c.sql`: 10 rows, 166 fields (seaart-ai, seo-ai, seo-writing-ai, serpstat, skedpal, slidebean, slidespeak, snappa, sourcely, sourcery).

SQL design: one UPDATE per row, setting only that row's differing fields. `logo_url`, `created_at`, and `updated_at` are never touched; the 461 matching rows are never touched. The WHERE clause validates the expected current values before applying (md5 conditions for text and JSON fields from the ground-truth md5s, literal values for scalars), so a row whose current values no longer match is left untouched. Each file is one transaction (BEGIN/COMMIT) and is idempotent: a re-run affects 0 rows.

Generation-time validation (aborts before writing on any failure): every proposed SET value checked equal to the verified local catalog (website against the seed); every WHERE md5 checked equal to an independently recomputed md5 of the backed-up current value; every diff field confirmed inside the known set (12 text, 7 JSON, 6 scalars); no NULL current values; batch slugs exactly equal to the diff slugs.

Pglite test (local, non-production), `correction_test_23.txt`: OVERALL PASS. Fresh pglite, diverged values loaded from the backup, all three files applied. (a) All 330 differing fields equal the proposed/local values, 23 of 23 rows. (b) All non-differing fields unchanged, 23 of 23 rows, including `logo_url`, `created_at`, `updated_at` untouched everywhere. (c) The 5 website corrections match the seed website values. (d) Idempotency: first run every UPDATE affected exactly 1 row; re-running all three files affected 0 rows and left state byte-identical; every old WHERE clause re-run as a count query returned 0.

Runs against live Supabase (SQL Editor, cloud Environment 2, signed in as imrafiul), all Success with no error:

- `corr_singles.sql` ran 10:14 (litmaps, make, tavily). Verified by VFY1: all 3 rows match local fingerprints; tavily last_checked now 2026-11-29.
- `corr_08b.sql` ran 10:17 (10 rows, 161 fields). Verified by VFY2: all 10 rows match local on all 7 fields checked (text md5, JSON md5, has_free, comm_status, paid_num, card_required, last_checked).
- `corr_08c.sql` ran 10:20 (10 rows, 166 fields). Verified by VFY3: all 10 rows match local on all 7 fields checked.

Total corrected in this task: 23 rows, 330 fields. Together with the 04_c batch (10 rows), all 33 diverged rows from Task 02 are now corrected. Zero rows were affected outside the 33: no other writes were run in the remediation window.

## 8. Final verification (Section 6 of the brief)

Run 10:21 to 10:23 on 3 Dec 2026 (queries FV-A, FV-B, FV-C, SQL Editor, cloud Environment 2). Full results are in `final_verification_23.txt` in the backup directory. Baselines are in `final_baselines.txt`.

### 8.1 FV-A: table aggregates (1 row)

| Check | Supabase now | Verified baseline | Result |
| --- | --- | --- | --- |
| total tools | 494 | 494 | PASS |
| distinct slugs | 494 | 494 | PASS |
| has_free true / false | 354 / 140 | 354 / 140 | PASS |
| paid_num sum | 16851.40 | 16851.40 | PASS |
| card_required true | 40 | 40 | PASS |
| update entries / tools with updates | 71 / 34 | 71 / 34 | PASS |
| alternative entries / tools with 0 alternatives | 1392 / 9 | 1392 / 9 | PASS |
| website null / logo_url not null | 0 / 0 | 0 / 0 | PASS |
| last_checked 11-29 / 11-30 / 12-01 / 12-02 | 139 / 80 / 206 / 69 | 139 / 80 / 206 / 69 | PASS |
| comm_status na / yes / no / yes-caveat / paid | 361 / 45 / 41 / 33 / 14 | 361 / 45 / 41 / 33 / 14 | PASS |

### 8.2 FV-B: whole-table fingerprint aggregate (1 row)

Rows 494. Aggregate md5 `836050dc0c76428e1c6659b4a3bb0a4a`, exactly equal to the aggregate computed locally from the verified catalog (md5 of per-row `slug|text_md5|json_md5` lines in slug order). This proves all 494 rows' text and JSON content matches the verified local catalog, including the 461 rows that were never touched. PASS.

### 8.3 FV-C: price_changes (12 rows)

All 12 rows match the seed per-row change_text md5s exactly, in id order (elicit 2, deepgram 1, continue 1, colossyan 3, cline 3, jamie 2), all dated 2026-12-01. No price-change record was added, removed, or altered. PASS.

### 8.4 Unaffected records unchanged

FV-B is the proof: if any of the 461 previously matching rows had changed, the whole-table aggregate md5 would differ from local. It is identical. The 461 rows are unchanged, and the 23 corrected rows now match local exactly. PASS.

## 9. Acceptance checks (Section 9 of the brief)

- A1 Complete recoverable backup exists. PASS. Section 3: full current values for the 23 rows, all 29 columns, validated 23 of 23; local catalog and meta backed up; rollback tested 23 of 23 in pglite.
- A2 All confirmed discrepancies corrected. PASS. 23 rows, 330 fields, each verified individually (VFY1, VFY2, VFY3) and in aggregate (FV-A, FV-B). Together with the 04_c batch, all 33 Task 02 divergences are corrected.
- A3 No unexplained conflicts remain. PASS. Zero unresolved fields; the SlidesAI and Tavily newer-date conflicts are resolved with evidence in Section 6; the divergence mechanism is unresolved but the values are established independently by three agreeing sources (local catalog, seed, chunks).
- A4 No legitimate newer information lost. PASS. Section 6: the newer Supabase timestamps were feeding corruption, not re-verification; routine's genuine 2026-12-01 update history was preserved.
- A5 All original records accounted for. PASS. 494 tools, 494 distinct slugs, no missing, no duplicates, no unexpected records; FV-B aggregate md5 matches local exactly.
- A6 Historical information preserved. PASS. 71 update entries across 34 tools, 12 price-change records unchanged, website values preserved (null 0), logo_url untouched (not null 0), created_at and updated_at never touched.
- A7 Production website deployment untouched. PASS. No build, no Vercel deployment, no push to main, no prebuild sync run. Repo still at 124 commits.

## 10. Production deployment status, restrictions, and open items

- Production deployment untouched. The live site still serves the 494-tool code; nothing in this task changed it. The daily watch added 71 tools to the artifact on 3 Dec (artifact now 565 tools); the GitHub re-sync to 565 has not been ordered and is not part of this task.
- All Section 7 restrictions were observed. No Task 03 work was started. The grant problem (anon and authenticated hold no SELECT grant; REST returns 42501) and the prebuild guard weakness found in Task 01 and Task 02 are still open and belong to Task 03.
- The 59 historical update records still live only in `data/tools.json` `updates` arrays (only 12 flattened into `price_changes`); reconciliation is a separate task.
- Admin user login verification at theaifact.com/admin/ is still pending (creation was unverified) and is not part of this task.
- Method notes for future work: (1) SQL Editor CSV downloads failed on both cloud browser environments on 3 Dec even though the editor showed correct row counts; text-based retrieval is the reliable fallback. (2) The row_to_json text channel and the per-field SELECT channel both paraphrased values on some rows; only a value plus md5 pair or a ground-truth md5 match settles a field. (3) The seed and chunk files on disk equal the verified local catalog 494 of 494; the divergent Supabase values existed only in Supabase.
- No unresolved conflicts remain in this task. Nothing is BLOCKED.
