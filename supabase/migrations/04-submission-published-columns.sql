-- Task 05B Point 4: published tracking columns on submissions.
-- Purpose: support the dashboard "Mark published" action. A submission
-- is only marked published when the corresponding tool is verified to
-- exist in the catalog; the dashboard helper markSubmissionPublished
-- checks that first and only then sets these two columns.
--
-- Columns:
-- - published_slug text: the slug of the published tool in the catalog.
--   Plain text, no foreign key: the catalog lives in the site code and
--   in the tools table, and a submission may be marked published only
--   after the tool is confirmed to exist, so a database-level link is
--   not required. NULL until marked published.
-- - published_at date: the date the submission was marked published.
--   NULL until marked published.
--
-- Integrity constraints (added here so a public insert cannot fake a
-- published marker):
-- - submissions_published_pair: published_slug and published_at are
--   set together or both NULL.
-- - submissions_published_not_pending: a pending submission cannot
--   carry a published slug. A public insert must be pending (the
--   Task 04 public insert policy enforces status = 'pending'), so a
--   public insert cannot set published_slug or published_at. Only the
--   admin, on an approved submission, can set them.
--
-- No RLS or grant change: the existing "submissions admin all" policy
-- (FOR ALL, admin UID only) already covers these columns, and the
-- public insert policy is unchanged.
--
-- Existing rows: both columns are NULL for all existing submissions.
-- No data is rewritten.
--
-- Status: PREPARED ONLY. Do NOT apply to production without separate
-- approval. Until this migration is applied, markSubmissionPublished
-- fails live (the columns do not exist) and the dashboard shows an
-- error; no submission is marked published.
-- Rollback: 04-submission-published-columns-rollback.sql in supabase/migrations-rollback/.

begin;

alter table public.submissions
  add column if not exists published_slug text,
  add column if not exists published_at date;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.submissions'::regclass
      and conname = 'submissions_published_pair'
  ) then
    alter table public.submissions
      add constraint submissions_published_pair
      check (published_slug is null and published_at is null
             or published_slug is not null and published_at is not null);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.submissions'::regclass
      and conname = 'submissions_published_not_pending'
  ) then
    alter table public.submissions
      add constraint submissions_published_not_pending
      check (published_slug is null or status <> 'pending');
  end if;
end $$;

comment on column public.submissions.published_slug is
  'Slug of the published tool in the catalog. Set only by the admin after confirming the tool exists. NULL until marked published.';
comment on column public.submissions.published_at is
  'Date the submission was marked published. Set only by the admin together with published_slug. NULL until marked published.';

commit;
