-- Task 05B Point 1: rollback for is_admin().
-- Drops the function. The dashboard RPC call then fails with
-- function-not-found again, and the dashboard shows the clean
-- "not enabled" denial. No data is touched. Idempotent: applying
-- it twice is safe.
-- Status: PREPARED ONLY, for separate approval with the migration.

begin;

drop function if exists public.is_admin();

commit;
