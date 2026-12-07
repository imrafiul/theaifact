-- Phase 1, Task 08.0, Point 2: rollback for the catalog-write
-- freeze infrastructure (00-catalog-write-freeze.sql).
--
-- Status: PREPARED ONLY. Do not run this file against production
-- without the owner's separate approval. This is the rollback for
-- the freeze infrastructure itself, not the normal way to end a
-- maintenance window: a window ends by switching the flag back to
-- 'off' (see the release sequence, Stage 7 and Stage 8). Run this
-- rollback only as a coordinated step, for example if the freeze
-- infrastructure must come out of the database entirely.
--
-- What it does: drops the guard trigger and function and deletes
-- the catalog_write_freeze flag row from site_settings. After it
-- runs, catalog writes are no longer guarded by the freeze at all.
-- It deletes no tool, no history row, and no other setting.
--
-- Order: run it only while the flag is 'off' or after the window
-- has ended. If the flag is 'on' when this runs, the window ends
-- with the infrastructure instead of with the flag switch; record
-- that in the release record either way.
--
-- This file lives in supabase/migrations-rollback/ with the other
-- rollbacks; its forward migration lives in supabase/migrations/.
--
-- DO NOT RUN this file against production without the owner's approval.

begin;

drop trigger if exists catalog_write_freeze_trigger on public.tools;
drop function if exists public.catalog_write_freeze_guard();

delete from public.site_settings
where key = 'catalog_write_freeze';

commit;

-- Verify with:
--   select count(*) from pg_trigger
--     where tgname = 'catalog_write_freeze_trigger';
--   -- expect 0
--   select count(*) from pg_proc
--     where proname = 'catalog_write_freeze_guard';
--   -- expect 0
--   select count(*) from public.site_settings
--     where key = 'catalog_write_freeze';
--   -- expect 0
