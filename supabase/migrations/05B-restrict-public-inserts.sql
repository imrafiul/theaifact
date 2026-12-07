-- Phase 1, Task 07, Point 3: public insert restrictions (05B).
--
-- Status: PREPARED ONLY. Do not run this file against production
-- without the user's separate approval. It is NOT applied by this
-- file existing; applying it is a separate, approved release step.
-- Nothing in this task was applied to production, pushed to GitHub,
-- or deployed.
--
-- This file is the second half of the split of the former migration
-- 05 (05-restrict-public-inserts-to-edge-functions.sql, Task 05B
-- corrections point5). That file is SUPERSEDED by 05A plus 05B and
-- must never be applied; see SUPERSEDED-05.md in this directory.
--
-- DEPENDENCY, READ FIRST. This migration must be applied ONLY after
-- all five of these are true, in this order:
--   1. The rate-limit infrastructure is in place (05A applied).
--   2. The two Edge Functions (newsletter-signup, submit-tool) are
--      deployed with the server-side credential held as Edge Function
--      secrets (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY). The
--      functions insert with the service_role key, which bypasses Row
--      Level Security, so they keep working after this migration.
--   3. The functions are verified end to end (valid signup, duplicate
--      signup, invalid input, honeypot, too-fast submit, rate limit,
--      valid submission).
--   4. The two forms are switched to call the endpoints instead of
--      inserting directly, and the switch is verified.
--   5. The switched forms are verified working through the endpoints.
-- Applying this migration before step 4 breaks both public forms:
-- direct browser inserts will be denied and nothing will be stored.
-- If the functions ever used the anon key instead of the server-side
-- credential, this migration must NOT be applied at all, because the
-- anon-key variant inserts under the public policies removed here.
--
-- What it does (restrictions only, creates nothing):
--   1. Drops the public INSERT policies on newsletter_subscribers
--      ("newsletter public insert") and submissions
--      ("submissions public insert"). Policy count goes from 12 to 10.
--   2. Revokes INSERT on both tables from anon.
-- After this, only the Edge Function path (service_role) and the
-- admin (authenticated, under the admin-all policies) can insert.
-- Ordinary authenticated users can no longer insert directly
-- either, because the dropped policies applied to public, which
-- includes authenticated.
--
-- What it does NOT change: no other policy, grant, role, default,
-- or CHECK constraint is changed. The 03-public-form-validation.sql
-- CHECK constraints stay in place and still validate service_role
-- inserts too. The admin-all policies on both tables are untouched,
-- so the dashboard can still read and delete subscribers and approve
-- submissions. Grants to authenticated are untouched. The rate-limit
-- objects from 05A are untouched.
--
-- Rollback: 05B-restrict-public-inserts-rollback.sql in supabase/migrations-rollback/
-- directory (restores the two public INSERT policies exactly as in
-- the Task 04 schema, and the anon INSERT grants). Warning: rolling
-- back while the Edge Functions are live and the forms call them
-- does NOT break the functions (service_role still inserts), but it
-- re-opens the direct-insert bypass, so roll back only as a
-- coordinated step (for example, to restore the old forms), never
-- as a silent fix.
--
-- Idempotent: policies are dropped IF EXISTS, and grants are
-- revoked with plain REVOKE (no error when already revoked).

begin;

-- ============ remove the direct public insert path ============
drop policy if exists "newsletter public insert" on public.newsletter_subscribers;
drop policy if exists "submissions public insert" on public.submissions;
revoke insert on public.newsletter_subscribers from anon;
revoke insert on public.submissions from anon;

commit;

-- Verify with:
--   select count(*) from pg_policies where schemaname = 'public';
--   -- expect 10 (12 before, minus the two dropped policies)
--   select count(*) from pg_policies
--     where schemaname = 'public'
--       and policyname in ('newsletter public insert', 'submissions public insert');
--   -- expect 0
--   select has_table_privilege('anon', 'public.newsletter_subscribers', 'INSERT');
--   -- expect f
--   select has_table_privilege('anon', 'public.submissions', 'INSERT');
--   -- expect f
--   select has_table_privilege('authenticated', 'public.newsletter_subscribers', 'INSERT');
--   -- expect t (grant untouched; RLS still blocks ordinary users)
