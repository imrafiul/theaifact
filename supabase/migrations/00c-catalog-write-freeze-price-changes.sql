-- Task 08, Final Stage 7 Safety Gate: freeze-gap correction.
--
-- Status: PREPARED ONLY. Do NOT apply to production without separate
-- owner approval. This file is NOT applied by existing; applying it
-- is a separate, approved release step before Stage 7 activation.
-- Nothing in this task was applied to production, pushed to GitHub,
-- or deployed.
--
-- Gap it closes: migration 00 created exactly one freeze trigger,
-- catalog_write_freeze_trigger, BEFORE INSERT OR UPDATE OR DELETE
-- on public.tools only. No trigger of any kind existed on
-- public.price_changes, so a direct price_changes INSERT (or
-- UPDATE or DELETE) succeeded while the freeze was ON. Verified in
-- isolation 6 Dec 2026: a direct insert went 12 to 13 while frozen.
--
-- Change: one new trigger on public.price_changes,
-- catalog_write_freeze_trigger_price_changes, BEFORE INSERT OR
-- UPDATE OR DELETE, calling the same catalog_write_freeze_guard
-- function. No change to the existing tools trigger, the guard
-- function, any RLS policy, or any grant.
--
-- Why this is safe with the v3 price-history trigger: the v3
-- trigger is AFTER UPDATE on public.tools and inserts into
-- price_changes in the same transaction. When the freeze is ON,
-- the BEFORE tools trigger refuses the tools update first, so
-- the v3 trigger never fires and no history row is written.
-- When the freeze is OFF, the guard lets the price_changes
-- insert through. The new trigger therefore never blocks a
-- legitimate v3 history write.
--
-- Rollback: 00c-catalog-write-freeze-price-changes-rollback.sql
-- in this directory (drops only this one trigger; the tools
-- trigger, the guard function and the flag stay in place).
--
-- Dependency: applies AFTER migration 00 (it calls the guard
-- function catalog_write_freeze_guard, so it fails if 00 was
-- not applied). It is independent of migration 02 v3; it only
-- adds a guard trigger on price_changes.
--
-- Tested in isolation on a restored copy of the post-correction
-- production database (see freeze-gap-tests.log): freeze ON
-- denies writes to tools and price_changes; freeze OFF allows
-- normal writes and v3 transactional price history; stale
-- sessions and READ COMMITTED in-flight transactions cannot
-- bypass the boundary. LIMITATION: a REPEATABLE READ (or
-- SERIALIZABLE) transaction whose first statement ran before
-- the freeze can still write, because the guard reads the flag
-- from the transaction's old snapshot. The mitigation is the
-- pre-lift content fingerprint check (any write that lands is
-- caught before the lift) plus the window procedure confirming
-- no long-lived admin transaction is open when the freeze is
-- set. The dashboard uses short autocommit statements, so this
-- case does not arise in normal use. Public forms and read-only
-- sync remain functional; backup_reader permissions unchanged.

begin;

drop trigger if exists catalog_write_freeze_trigger_price_changes on public.price_changes;
create trigger catalog_write_freeze_trigger_price_changes
before insert or update or delete on public.price_changes
for each row execute function public.catalog_write_freeze_guard();

comment on trigger catalog_write_freeze_trigger_price_changes on public.price_changes is
  'Freeze guard: refuses price_changes writes while catalog_write_freeze is on, same as the tools trigger.';

commit;

-- Verify with:
--   select count(*) from pg_trigger where tgname = 'catalog_write_freeze_trigger_price_changes';
--   -- expect 1
--   select count(*) from public.price_changes;
--   -- expect the count from before the migration (12 on the live baseline)
--   select count(*) from pg_trigger where tgname = 'catalog_write_freeze_trigger';
--   -- expect 1 (the tools trigger is untouched)
