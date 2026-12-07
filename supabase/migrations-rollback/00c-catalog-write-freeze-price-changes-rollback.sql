-- Task 08, Final Stage 7 Safety Gate: rollback for the freeze-gap
-- correction (migration 00c).
--
-- Drops only the price_changes freeze trigger. The tools trigger,
-- the guard function and the flag stay in place. The freeze
-- behaviour on public.tools is unchanged after this rollback;
-- only the price_changes gap returns (a direct price_changes
-- write would succeed while frozen, as before 00c).

begin;

drop trigger if exists catalog_write_freeze_trigger_price_changes on public.price_changes;

commit;

-- Verify with:
--   select count(*) from pg_trigger where tgname = 'catalog_write_freeze_trigger_price_changes';
--   -- expect 0
--   select count(*) from pg_trigger where tgname = 'catalog_write_freeze_trigger';
--   -- expect 1 (the tools trigger is untouched)
--   select value from public.site_settings where key = 'catalog_write_freeze';
--   -- expect the value from before the rollback ('off' in normal state)
