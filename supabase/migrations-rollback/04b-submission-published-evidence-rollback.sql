-- Task 05B corrections, Point 3: rollback for
-- 04b-submission-published-evidence.sql
--
-- Status: NOT APPLIED (neither the migration nor this rollback has been
-- run against production). Run this only with the user's approval.
--
-- Removes the evidence CHECK constraint and the published_evidence
-- column only. The published_slug and published_at columns from 04
-- are untouched. Submission rows survive; any stored evidence text is
-- lost with the column, so export it first if it matters.
--
-- Idempotent: safe to run more than once.

alter table public.submissions
  drop constraint if exists submissions_published_evidence_needs_slug;

alter table public.submissions
  drop column if exists published_evidence;

-- Verify with:
--   select count(*) from information_schema.columns
--     where table_schema = 'public' and table_name = 'submissions'
--       and column_name = 'published_evidence';
--   -- expect 0
--   select count(*) from pg_constraint where conrelid = 'public.submissions'::regclass
--     and conname = 'submissions_published_evidence_needs_slug';
--   -- expect 0
--   select count(*) from public.submissions;
--   -- expect the count from before the rollback (rows are kept)
