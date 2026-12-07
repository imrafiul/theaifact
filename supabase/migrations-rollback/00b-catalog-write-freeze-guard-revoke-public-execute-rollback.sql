-- Rollback for 00b: re-grant EXECUTE on the freeze guard function to
-- PUBLIC, restoring the PostgreSQL default that migration 00 left in
-- place. Only run as a coordinated rollback of the Stage 2 close-out
-- correction (migration
-- 00b-catalog-write-freeze-guard-revoke-public-execute.sql).

begin;
grant execute on function public.catalog_write_freeze_guard() to public;
commit;
