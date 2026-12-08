-- Rollback for 05C-service-role-form-insert-grants.sql
-- (Phase 1, Task 08, Stage 6 blocker fix 1).
-- FOR SEPARATE APPROVAL, same as the migration. Do NOT apply to
-- production in this task. Run in the Supabase dashboard SQL Editor.
--
-- What it removes: the two INSERT grants on newsletter_subscribers
-- and submissions for service_role only. No policy, grant, row, or
-- object on any other table is touched. No subscriber or submission
-- row is touched.
--
-- ORDER WARNING: roll back BEFORE removing the Edge Functions (or
-- before any step that leaves the functions as the only submission
-- path). Rolling back while the functions are live makes every
-- submit return 500. If the functions are already removed and the
-- direct public insert path is restored, this rollback is safe.
--
-- Idempotent: plain REVOKE statements (no error when already
-- revoked). Safe to run more than once.

begin;

revoke insert on public.newsletter_subscribers from service_role;
revoke insert on public.submissions from service_role;

commit;

-- Verify with:
--   select has_table_privilege('service_role', 'public.newsletter_subscribers', 'INSERT');
--   -- expect f
--   select has_table_privilege('service_role', 'public.submissions', 'INSERT');
--   -- expect f
--   select count(*) from pg_policies where schemaname = 'public';
--   -- expect 12 (unchanged)
