-- Task 08, Stage 5 follow-up: publication constraint correction.
--
-- Status: APPLIED to production 5 Dec 2026 23:41 +06 (17:41 UTC).
-- Approved by the owner 5 Dec 2026 23:34 +06 (correction + amendment).
-- This file was prepared in Stage 5 and applied after Stage 6, before
-- Stage 7, per the Stage 5 brief. Original evidence file SHA-256
-- 11defef6876f9f4312e88a839bd436b1f0e7a21ee0133c3a635d82663dd2ae38.
--
-- What it corrects (two conditions recorded in the Stage 5 brief):
--   1. Stage 4 permits published_slug and published_at without
--      published_evidence. The Stage 4 pair constraint tied only
--      slug and date together; evidence was optional.
--   2. The Stage 4 publication constraint excludes pending status
--      but does not explicitly require approved status. A row with
--      status 'rejected' (not pending) could carry a published
--      marker under the old rule.
--
-- Changes:
--   1. submissions_published_pair (same name, new definition):
--      published_slug, published_at AND published_evidence are set
--      together or all NULL. Evidence is now required with the
--      published marker, not optional.
--   2. submissions_published_not_pending is REPLACED by
--      submissions_published_approved_only (renamed, because the
--      rule is now "approved only", not merely "not pending"):
--      published_slug may be set only when status = 'approved'.
--      A rejected row (or any non-approved status) cannot carry a
--      published marker.
--   3. submissions_published_evidence_needs_slug is KEPT unchanged.
--      It is now implied by the new pair constraint (evidence
--      non-null forces all three non-null, hence slug non-null),
--      but it is retained to keep this correction minimal; it costs
--      nothing and can never fire independently.
--
-- No RLS or grant change. No data is rewritten: the existing 4
-- pending submissions all have NULL published columns, so they
-- satisfy the new constraints. No new tool is imported or published.
-- At application time (5 Dec 2026) there were 5 pending submissions
-- (ids 19-23), all with NULL published columns; all 5 satisfy the new
-- constraints and were preserved unchanged.
--
-- Dependency: applies AFTER migrations 04 and 04b (Stage 4). It
-- references published_slug, published_at and published_evidence,
-- so it fails if Stage 4 was not applied.
--
-- Rollback: publication-constraint-correction-rollback.sql in this
-- directory (restores the Stage 4 pair definition and the
-- submissions_published_not_pending constraint).
--
-- Tested in isolation on a restored copy of the post-Stage-4
-- database with 05A applied (see publication-correction-tests.log):
-- the 4 existing pending rows still satisfy the new constraints;
-- slug+date without evidence is rejected by the new pair
-- constraint; a published marker on a rejected row is rejected by
-- the approved-only constraint; evidence without slug is rejected;
-- a complete published set on an approved row succeeds.

begin;

alter table public.submissions
  drop constraint if exists submissions_published_pair;
alter table public.submissions
  add constraint submissions_published_pair
  check (published_slug is null and published_at is null and published_evidence is null
         or published_slug is not null and published_at is not null and published_evidence is not null);

alter table public.submissions
  drop constraint if exists submissions_published_not_pending;
alter table public.submissions
  add constraint submissions_published_approved_only
  check (published_slug is null or status = 'approved');

comment on constraint submissions_published_pair on public.submissions is
  'Published marker columns (published_slug, published_at, published_evidence) are set together or all NULL. Evidence is required with the published marker.';
comment on constraint submissions_published_approved_only on public.submissions is
  'A published marker may be set only on an approved submission. Pending, rejected, or any other status cannot carry a published marker.';

commit;
