-- Rollback for 05A-rate-limit-infrastructure.sql
-- (Phase 1, Task 07, Point 3).
-- FOR SEPARATE APPROVAL, same as the migration. Do NOT apply to
-- production in this task. Run in the Supabase dashboard SQL Editor.
--
-- What it removes: the rate-limit function and table created by 05A
-- only. No policy, grant, row, or object on any other table is
-- touched. No subscriber or submission row is touched; only the
-- rate-limit counting rows are dropped with the table.
--
-- ORDER WARNING: roll back 05B FIRST if 05B was applied. Rolling
-- back 05A while 05B is still in place leaves the Edge Functions
-- calling a missing RPC while the direct public insert path is
-- still closed, which breaks both public forms. The correct reverse
-- order is 05B rollback, then this file.
--
-- Idempotent: drops use IF EXISTS. Safe to run more than once.

begin;

drop function if exists public.check_form_rate_limit(text, text, text, timestamptz, integer);
drop table if exists public.form_rate_limits;

commit;

-- Verify with:
--   select count(*) from pg_proc where proname = 'check_form_rate_limit';
--   -- expect 0
--   select count(*) from information_schema.tables
--     where table_schema = 'public' and table_name = 'form_rate_limits';
--   -- expect 0
--   select count(*) from pg_policies where schemaname = 'public';
--   -- expect the count from before the 05A rollback (12 if 05B was
--   -- already rolled back, 10 if 05B is still applied)
