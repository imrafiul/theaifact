-- Task 05B corrections, Point 3: published evidence column on
-- submissions (ADDITIONAL migration, applies AFTER
-- 04-submission-published-columns.sql).
--
-- Purpose: support the corrected markSubmissionPublished, which
-- verifies publication against the LIVE deployed catalog (the live
-- sitemap at https://theaifact.com/sitemap.xml) and records the
-- deployment evidence with the published marker.
--
-- Column:
-- - published_evidence text: the evidence for the published marker,
--   for example "Live sitemap https://theaifact.com/sitemap.xml lists
--   https://theaifact.com/chatgpt-review/ (checked 2026-12-04)."
--   NULL until marked published. Plain text, no foreign key.
--
-- Integrity constraint (added here so evidence cannot exist without a
-- published marker):
-- - submissions_published_evidence_needs_slug: published_evidence may
--   be set only when published_slug is set. (The pair constraint from
--   04 already ties published_slug to published_at.)
--
-- Dependency: apply 04-submission-published-columns.sql FIRST. This
-- file references published_slug in its CHECK constraint, so it fails
-- if 04 has not been applied. If 04 is not applied, do not apply this
-- file.
--
-- No RLS or grant change: the existing "submissions admin all" policy
-- (FOR ALL, admin UID only) already covers this column, and the public
-- insert policy is unchanged. A public insert cannot set
-- published_evidence to a non-NULL value and have it survive as
-- published evidence, because the not-pending constraint from 04
-- blocks any published marker on a pending row, and this file's
-- constraint blocks evidence without a published slug.
--
-- Existing rows: published_evidence is NULL for all existing
-- submissions. No data is rewritten.
--
-- Status: PREPARED ONLY. Do NOT apply to production without separate
-- approval. Until this migration (and 04) is applied,
-- markSubmissionPublished fails live (the columns do not exist) and
-- the dashboard shows an error; no submission is marked published.
-- Rollback: 04b-submission-published-evidence-rollback.sql in supabase/migrations-rollback/
-- directory.

begin;

alter table public.submissions
  add column if not exists published_evidence text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.submissions'::regclass
      and conname = 'submissions_published_evidence_needs_slug'
  ) then
    alter table public.submissions
      add constraint submissions_published_evidence_needs_slug
      check (published_evidence is null or published_slug is not null);
  end if;
end $$;

comment on column public.submissions.published_evidence is
  'Evidence that the tool is in the live deployed catalog: the live sitemap URL, the matched review URL, and the check date. Set only by the admin together with published_slug and published_at, after the live catalog check. NULL until marked published.';

commit;
