-- Phase 1, Task 07, Point 3: rate-limit infrastructure (05A).
--
-- Status: PREPARED ONLY. Do not run this file against production
-- without the user's separate approval. It is NOT applied by this
-- file existing; applying it is a separate, approved release step.
-- Nothing in this task was applied to production, pushed to GitHub,
-- or deployed.
--
-- This file is one half of the split of the former migration 05
-- (05-restrict-public-inserts-to-edge-functions.sql, Task 05B
-- corrections point5). That file is SUPERSEDED by 05A plus 05B and
-- must never be applied; see SUPERSEDED-05.md in this directory.
-- The split exists because the original 05 bundled two things with
-- different deployment constraints: creating the rate-limit objects
-- (safe any time) and removing the direct public insert path (safe
-- only after the Edge Functions and the switched forms are live and
-- verified). Bundling them meant the infrastructure could not be
-- created early, and a single-file apply could break the public
-- forms if run at the wrong time.
--
-- REQUIRED ORDER (full sequence in sequence-changes-task07.md):
--   1. 05A rate-limit infrastructure (this file)
--   2. Edge Functions deployment
--   3. Edge Functions verification
--   4. Website form switch
--   5. Form verification
--   6. 05B direct public insert restrictions (LAST)
--
-- What this file does (infrastructure only, restricts nothing):
--   1. Creates public.form_rate_limits (hashed IP / hashed email,
--      endpoint, scope, window start, count) with a unique key on
--      (endpoint, scope, key_hash, window_start). Row Level Security
--      is enabled with no public policy; only service_role is
--      granted access. No raw IP address or email address is stored.
--      backup_reader is granted SELECT on the table and SELECT only
--      on its sequence (Task 08B, Point 4; Task 08 Stage 1
--      Correction 1): without the table grant the daily pg_dump,
--      which runs as backup_reader over the public schema, cannot
--      lock the table and the dump fails outright, so the table
--      would be missing from every post-release backup. SELECT only
--      on the sequence is enough (Task 06C, Point 2): pg_dump dumps
--      the exact setval statements and the restore sets them, while
--      nextval and setval fail with permission denied for
--      backup_reader, so no USAGE grant is needed. The grant is
--      read-only and the rows stay unreadable in the dump anyway,
--      because RLS is enabled with no policy for backup_reader, so
--      the dumped table is empty; that is safe because the rows are
--      ephemeral counters (see Backup below).
--   2. Creates public.check_form_rate_limit(endpoint, scope,
--      key_hash, window_start, limit) as a SECURITY DEFINER
--      function. It deletes rows older than 24 hours, then atomically
--      increments the counter for the window (INSERT ... ON CONFLICT
--      DO UPDATE) and returns true when the new count is within the
--      limit. Atomic increment matters: a plain select-then-insert
--      in the function could let two concurrent requests both slip
--      under the limit. EXECUTE is granted only to service_role.
--
-- What it does NOT change: no policy on any existing table, no grant
-- on any existing table, no role, no default, no CHECK constraint on
-- any existing table. The two public INSERT policies on
-- newsletter_subscribers and submissions stay in place, and anon
-- INSERT on both tables stays granted, so the public forms keep
-- working exactly as before after this file is applied. Only 05B
-- removes that path. The admin-all policies are untouched.
--
-- Why this file is safe to apply on its own: it creates two new
-- objects that nothing calls yet. The Edge Functions call the RPC
-- only after they are deployed, and the forms keep inserting
-- directly until 05B. Applying 05A early (for example together
-- with migrations 01 to 04b) is safe and is the recommended order,
-- because it removes the infrastructure from the critical path of
-- the later, riskier 05B step.
--
-- Rollback: 05A-rate-limit-infrastructure-rollback.sql in supabase/migrations-rollback/
-- (drops the function and the table). Roll back 05B
-- FIRST if 05B was applied; rolling back 05A while 05B is still in
-- place would leave the Edge Functions calling a missing RPC while
-- the direct insert path is still closed, which breaks both forms.
--
-- Idempotent: the table uses CREATE TABLE IF NOT EXISTS, the
-- function uses CREATE OR REPLACE, grants are plain GRANT and
-- REVOKE (no error when already granted or revoked).
--
-- Backup: pg_dump exports the whole database, so the new table
-- (schema and rows) and the new function are included in the daily
-- complete backup with no procedure change. See
-- backup-coverage-note.md in this directory. The table rows are
-- ephemeral counters; after a restore an empty table only resets
-- the limits, which is safe. The schema, the function, and the
-- policies must be restored; the rows need not be. Note the rows
-- are in fact empty in the backup, not by choice but by RLS: the
-- dump runs as backup_reader with --enable-row-security, and RLS
-- is enabled on this table with no policy for backup_reader, so
-- pg_dump reads zero rows. The backup_reader SELECT grant above
-- is what lets pg_dump lock and dump the table at all (Task 08B,
-- Point 4; without it the dump fails outright). The sequence state
-- is dumped with the table.

begin;

-- ============ rate-limit table ============
create table if not exists public.form_rate_limits (
  id bigint generated always as identity primary key,
  endpoint text not null check (endpoint in ('newsletter-signup', 'submit-tool')),
  scope text not null check (scope in ('ip', 'email')),
  key_hash text not null,
  window_start timestamptz not null,
  count integer not null default 1 check (count >= 1),
  created_at timestamptz not null default now(),
  unique (endpoint, scope, key_hash, window_start)
);

alter table public.form_rate_limits enable row level security;

revoke all on public.form_rate_limits from anon, authenticated, public;
grant select, insert, update, delete on public.form_rate_limits to service_role;
grant usage, select on sequence public.form_rate_limits_id_seq to service_role;

-- Backup coverage (Task 08B, Point 4; Task 08 Stage 1 Correction 1):
-- the daily complete backup runs pg_dump as backup_reader over the
-- whole public schema. pg_dump locks every table it dumps, so
-- without a grant on this table the dump fails with permission
-- denied and the table is missing from every post-release backup.
-- SELECT on the table and SELECT only on its sequence let
-- backup_reader lock and dump it. SELECT only on the sequence is
-- enough (Task 06C, Point 2): the dump carries the exact setval
-- statements and the restore sets them, while nextval and setval
-- fail with permission denied for backup_reader, so no USAGE grant
-- is needed. This changes no write privilege and no row visibility:
-- RLS stays enabled with no policy for backup_reader, so the dumped
-- table carries zero rows (the counter rows are ephemeral and an
-- empty table after a restore only resets the limits). The
-- backup_reader grant check becomes 6 tables (was 5) after this
-- migration is applied.
grant select on public.form_rate_limits to backup_reader;
grant select on sequence public.form_rate_limits_id_seq to backup_reader;

-- ============ atomic rate-limit check ============
create or replace function public.check_form_rate_limit(
  p_endpoint text,
  p_scope text,
  p_key_hash text,
  p_window_start timestamptz,
  p_limit integer
)
returns boolean
language sql
security definer
set search_path = public
as $$
  delete from public.form_rate_limits
    where window_start < now() - interval '24 hours';
  insert into public.form_rate_limits (endpoint, scope, key_hash, window_start, count)
    values (p_endpoint, p_scope, p_key_hash, p_window_start, 1)
    on conflict (endpoint, scope, key_hash, window_start)
    do update set count = public.form_rate_limits.count + 1
    returning count <= p_limit;
$$;

revoke execute on function public.check_form_rate_limit(text, text, text, timestamptz, integer) from public;
grant execute on function public.check_form_rate_limit(text, text, text, timestamptz, integer) to service_role;

commit;

-- Verify with:
--   select count(*) from information_schema.tables
--     where table_schema = 'public' and table_name = 'form_rate_limits';
--   -- expect 1
--   select count(*) from pg_proc where proname = 'check_form_rate_limit';
--   -- expect 1
--   select prosecdef from pg_proc where proname = 'check_form_rate_limit';
--   -- expect t (security definer, by design, EXECUTE only to service_role)
--   select has_function_privilege('anon', 'public.check_form_rate_limit(text, text, text, timestamptz, integer)', 'EXECUTE');
--   -- expect f
--   select has_function_privilege('service_role', 'public.check_form_rate_limit(text, text, text, timestamptz, integer)', 'EXECUTE');
--   -- expect t
--   select has_table_privilege('backup_reader', 'public.form_rate_limits', 'SELECT');
--   -- expect t (Task 08B, Point 4: lets the daily pg_dump lock and dump the table)
--   select has_sequence_privilege('backup_reader', 'public.form_rate_limits_id_seq', 'SELECT');
--   -- expect t
--   select has_sequence_privilege('backup_reader', 'public.form_rate_limits_id_seq', 'USAGE');
--   -- expect f (Task 08 Stage 1 Correction 1: SELECT only, Task 06C Point 2)
--   select count(*) from pg_policies
--     where schemaname = 'public'
--       and tablename in ('newsletter_subscribers', 'submissions')
--       and policyname in ('newsletter public insert', 'submissions public insert');
--   -- expect 2 (the public insert path is untouched by 05A)
--   select count(*) from pg_policies where schemaname = 'public';
--   -- expect 12 (unchanged)
