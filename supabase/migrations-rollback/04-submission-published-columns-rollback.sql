-- Task 05B Point 4: rollback for the published tracking columns.
-- Drops the two CHECK constraints and the published_slug and
-- published_at columns from submissions. Any values already stored
-- in those columns are lost; the submission rows themselves are
-- untouched. Idempotent: applying it twice is safe.
-- Status: PREPARED ONLY, for separate approval with the migration.

begin;

alter table public.submissions
  drop constraint if exists submissions_published_pair,
  drop constraint if exists submissions_published_not_pending;

alter table public.submissions
  drop column if exists published_slug,
  drop column if exists published_at;

commit;
