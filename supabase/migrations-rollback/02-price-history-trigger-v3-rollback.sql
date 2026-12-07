-- Phase 1, Task 07, Point 5: rollback for
-- 02-price-history-trigger-v3.sql
--
-- Status: NOT APPLIED (neither the migration nor this rollback has been
-- run against production). Run this only with the user's approval, as
-- part of the same release decision as the migration.
--
-- Removes the trigger and the trigger function only. History rows the
-- trigger already wrote stay in public.price_changes; they are
-- ordinary log rows and are not deleted by this rollback. The v2
-- dedupe index price_changes_one_change_per_day_idx is NOT restored
-- (v2 is superseded by v3 and must never be applied again). After
-- this rollback, tool edits write no history row at all until the
-- trigger is re-applied or the dashboard's own history insert is
-- restored (the pre-correction dashboard code), so do not roll back
-- without a plan for history logging. Roll back the dashboard code
-- together with this migration, as one paired step.
--
-- Idempotent: safe to run more than once.

begin;

drop trigger if exists tools_fact_change_history_trigger on public.tools;
drop function if exists public.tools_fact_change_history();

commit;

-- Verify with:
--   select count(*) from pg_trigger where tgname = 'tools_fact_change_history_trigger';
--   -- expect 0
--   select count(*) from pg_proc where proname = 'tools_fact_change_history';
--   -- expect 0
--   select count(*) from pg_indexes where indexname = 'price_changes_one_change_per_day_idx';
--   -- expect 0 (the v2 index stays gone; it is not restored)
--   select count(*) from public.price_changes;
--   -- expect the count from before the rollback (rows are kept)
