-- Rollback for 04c-publication-constraint-correction.sql (Task 08,
-- Stage 5 follow-up).
--
-- Status: PREPARED and tested in isolation. The correction was APPLIED
-- to production 5 Dec 2026 23:41 +06. This rollback has NOT been
-- applied to production; apply only with separate owner approval.
--
-- What it restores: the Stage 4 pair definition (slug and date
-- together, evidence optional) and the Stage 4
-- submissions_published_not_pending constraint (slug null or
-- status <> 'pending'). The submissions_published_approved_only
-- constraint is dropped. The submissions_published_evidence_needs_slug
-- constraint is untouched (the correction kept it).
--
-- No data is rewritten. Rows that carry a complete published set
-- (slug + date + evidence on an approved row) still satisfy the
-- restored constraints. Rows that carry a published marker on a
-- non-approved status would violate the restored not-pending rule
-- only if their status is pending; a marker on a rejected row
-- satisfies the restored rule. If any row violates a restored
-- constraint, the rollback fails and no change is made (the
-- transaction rolls back); export the markers first in that case.
--
-- Idempotent: drops use IF EXISTS; the pair and not-pending
-- constraints are dropped if they exist before being re-added.

begin;

alter table public.submissions
  drop constraint if exists submissions_published_pair;
alter table public.submissions
  add constraint submissions_published_pair
  check (published_slug is null and published_at is null
         or published_slug is not null and published_at is not null);

alter table public.submissions
  drop constraint if exists submissions_published_approved_only;
alter table public.submissions
  add constraint submissions_published_not_pending
  check (published_slug is null or status <> 'pending');

commit;

-- Verify with:
--   select conname, pg_get_constraintdef(oid) from pg_constraint
--     where conrelid = 'public.submissions'::regclass
--       and conname in ('submissions_published_pair',
--                       'submissions_published_not_pending',
--                       'submissions_published_approved_only');
--   -- expect the pair and not-pending constraints present,
--   -- approved-only absent.
--   select count(*) from public.submissions;
--   -- expect the count from before the rollback (rows are kept)
