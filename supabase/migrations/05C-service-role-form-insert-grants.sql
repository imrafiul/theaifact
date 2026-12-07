-- Phase 1, Task 08, Stage 6 blocker fix 1: service_role INSERT grants
-- for the public-form Edge Functions (05C).
--
-- Status: PREPARED ONLY. Do not run this file against production
-- without the user's separate approval. It is NOT applied by this
-- file existing; applying it is a separate, approved step. Nothing
-- in this task was applied to production, pushed to GitHub, or
-- deployed.
--
-- Background: the Edge Functions insert into newsletter_subscribers
-- and submissions through PostgREST with the service_role key
-- (Prefer: return=minimal, plain POST, no RETURNING, no UPSERT, no
-- read-back). service_role bypasses RLS (rolbypassrls true), but
-- BYPASSRLS only skips RLS policies; it does not grant table
-- privileges. Production service_role held only Dxtm (TRUNCATE,
-- REFERENCES, TRIGGER, MAINTAIN) on both tables, so every function
-- insert failed with 42501 permission denied and the endpoints
-- returned 500. The isolated tests used a fake adapter and never
-- tested the real grants, which is why this was not caught earlier.
--
-- Minimum grant (verified in isolation against a role that
-- reproduces production service_role: rolbypassrls true, Dxtm only,
-- no INSERT/SELECT/USAGE):
--   INSERT on newsletter_subscribers and submissions.
-- Sequence access is NOT required: the identity columns call nextval
-- internally, and the internal identity default does not check USAGE
-- on the sequence. Verified in isolation (grants-minimum-test.log
-- and grants-minimum-test-followup.log): INSERT alone lets the plain
-- insert succeed on both tables; a role with INSERT but no USAGE
-- inserts successfully, and a role with INSERT + USAGE + SELECT on
-- the sequences inserts identically, so USAGE and SELECT on the
-- sequences add nothing. INSERT without USAGE fails only when the
-- statement uses RETURNING, because RETURNING needs SELECT on the
-- table; the adapter uses Prefer: return=minimal and never uses
-- RETURNING, so no SELECT is needed. USAGE and SELECT on the
-- sequences were tested and found unnecessary and are deliberately
-- NOT granted. If the adapter ever changes to RETURNING, SELECT on
-- the two tables would be needed.
--
-- What it does NOT change: no grant on tools, price_changes, or
-- site_settings; no SELECT, UPDATE, DELETE, or ALL on the form
-- tables; no RLS policy change; no backup_reader change; no role
-- attribute change. The public INSERT policies and anon INSERT grants
-- stay in place (migration 05B removes that path later, after the
-- Edge Functions and the switched forms are live and verified).
--
-- Idempotent: plain GRANT statements (no error when already granted).
--
-- Rollback: 05C-service-role-form-insert-grants-rollback.sql
-- (revokes the two INSERT grants). Roll back BEFORE removing the
-- Edge Functions, or the functions will return 500 on every submit.
-- Rollback is tested in isolation in grants-rollback-test.log.

begin;

grant insert on public.newsletter_subscribers to service_role;
grant insert on public.submissions to service_role;

commit;

-- Verify with:
--   select has_table_privilege('service_role', 'public.newsletter_subscribers', 'INSERT');
--   -- expect t
--   select has_table_privilege('service_role', 'public.submissions', 'INSERT');
--   -- expect t
--   select has_table_privilege('service_role', 'public.newsletter_subscribers', 'SELECT');
--   -- expect f (not granted; the adapter never reads)
--   select has_table_privilege('service_role', 'public.submissions', 'SELECT');
--   -- expect f
--   select has_sequence_privilege('service_role', 'public.newsletter_subscribers_id_seq', 'USAGE');
--   -- expect f (not granted; the identity default does not need it)
--   select has_sequence_privilege('service_role', 'public.submissions_id_seq', 'USAGE');
--   -- expect f
--   select count(*) from pg_policies where schemaname = 'public';
--   -- expect 12 (unchanged)
