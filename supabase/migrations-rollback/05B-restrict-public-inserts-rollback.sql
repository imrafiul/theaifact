-- Rollback for 05B-restrict-public-inserts.sql
-- (Phase 1, Task 07, Point 3).
-- FOR SEPARATE APPROVAL, same as the migration. Do NOT apply to
-- production in this task. Run in the Supabase dashboard SQL Editor.
--
-- What it restores: the exact Task 04 public INSERT policies on
-- newsletter_subscribers and submissions, and the anon INSERT grants
-- on both tables, so direct browser inserts work again exactly as
-- before migration 05B. The rate-limit objects from 05A are NOT
-- touched by this file; roll back 05A separately if the
-- infrastructure itself must go (only after this file).
--
-- WARNING: rolling back while the Edge Functions are live and the
-- forms call them does NOT break the functions (service_role still
-- inserts), but it re-opens the direct-insert bypass the migration
-- closed, so a direct caller can insert again and can see the 23505
-- duplicate error. Roll back only as a coordinated step (for
-- example, to restore the old forms), never as a silent fix.
-- Rows inserted by the functions are kept: no subscriber or
-- submission row is touched.
--
-- Idempotent: policies are dropped before re-creation, grants are
-- plain GRANT.

begin;

-- ============ restore the direct public insert path ============
drop policy if exists "newsletter public insert" on public.newsletter_subscribers;
create policy "newsletter public insert" on public.newsletter_subscribers
  for insert to public
  with check (email is not null and btrim(email) <> '');

drop policy if exists "submissions public insert" on public.submissions;
create policy "submissions public insert" on public.submissions
  for insert to public
  with check (status = 'pending' and reason is null);

grant insert on public.newsletter_subscribers to anon;
grant insert on public.submissions to anon;

commit;

-- Verify with:
--   select count(*) from pg_policies where schemaname = 'public';
--   -- expect 12 (10 while 05B was applied, plus the two restored)
--   select has_table_privilege('anon', 'public.newsletter_subscribers', 'INSERT');
--   -- expect t
--   select has_table_privilege('anon', 'public.submissions', 'INSERT');
--   -- expect t
