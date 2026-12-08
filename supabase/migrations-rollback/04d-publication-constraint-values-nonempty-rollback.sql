-- Rollback for 04d-publication-constraint-values-nonempty.sql (Task 08,
-- publication constraint correction).
--
-- Status: PREPARED and tested in isolation. The amendment was APPLIED
-- to production 5 Dec 2026 23:42 +06. This rollback has NOT been
-- applied to production; apply only with separate owner approval.
--
-- What it removes: only the submissions_published_values_nonempty
-- constraint added by the amendment. The correction's constraints
-- (submissions_published_pair, submissions_published_approved_only,
-- submissions_published_evidence_needs_slug) stay in place.
--
-- Effect of rolling back: empty or whitespace-only published slugs
-- and evidence become acceptable again (the gap returns). No data
-- is rewritten. Rows that carry a complete published set with
-- non-empty values still satisfy the remaining constraints.
--
-- Idempotent: the drop uses IF EXISTS. Safe to run more than once.

begin;

alter table public.submissions
  drop constraint if exists submissions_published_values_nonempty;

commit;

-- Verify with:
--   select conname from pg_constraint
--     where conrelid = 'public.submissions'::regclass
--       and conname = 'submissions_published_values_nonempty';
--   -- expect 0 rows (constraint absent).
--   select count(*) from public.submissions;
--   -- expect the count from before the rollback (rows are kept).
