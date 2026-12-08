-- Phase 1, Task 08.0, Point 2: catalog-write freeze infrastructure.
--
-- Status: PREPARED ONLY. Do not run this file against production
-- without the owner's separate approval, and do not run it without
-- the release sequence. It is NOT applied by this file existing;
-- applying it is a separate, approved release step (Stage 2 of the
-- revised release sequence). Nothing in this task was applied to
-- production, pushed to GitHub, or deployed.
--
-- What it does: creates the freeze flag and the guard trigger that
-- the release maintenance window uses. While the flag is 'off' this
-- changes nothing about how the catalog behaves: the guard trigger
-- runs on every write to public.tools, reads the flag, finds it
-- 'off', and lets the write through. The flag is switched to 'on'
-- only for the controlled window in Stage 7 (before the v3 trigger
-- migration and the website deploy) and switched back to 'off' at
-- the end of Stage 8, after the new code is verified live.
--
-- Why a database trigger and not only a dashboard check: the
-- dashboard check (see the prepared patch
-- catalog-write-freeze-dashboard.patch in the Task 08.0 Point 2
-- evidence dir)
-- only exists in the NEW dashboard code. An old dashboard tab, a
-- second browser, a script, or the SQL Editor does not run that
-- code, so a dashboard-only check cannot stop them. The guard
-- trigger runs inside the database on every INSERT, UPDATE, and
-- DELETE on public.tools, so it stops every writer the same way,
-- including old tabs. The dashboard check is a courtesy that shows
-- a clear message before a request is attempted; the trigger is
-- the enforcement.
--
-- Why the guard function is SECURITY DEFINER: the function must
-- read the flag the same way for every writer, whatever that
-- writer's own position on site_settings is. site_settings has RLS
-- with an admin-only policy, so a plain function running as an
-- ordinary caller could not read the flag and would fail with a
-- confusing permissions error instead of the freeze message. The
-- function is SECURITY DEFINER so it bypasses RLS for this one
-- read, with a fixed search_path. It takes no arguments, builds no
-- dynamic SQL, writes nothing, and returns only true or false, so
-- the definer privilege cannot be turned into anything else.
--
-- Scope: the freeze covers catalog writes only, that is INSERT,
-- UPDATE, and DELETE on public.tools. It does NOT block reads, it
-- does NOT block the public forms (newsletter_subscribers and
-- submissions are untouched, so signups and submissions keep
-- working during the window), and it does NOT block the sync (the
-- sync only reads from the database; see the release sequence).
-- price_changes is not guarded directly, because it is only ever
-- written as a side effect of a tools update: by the v3 trigger in
-- the same transaction (new code), or by the old dashboard code
-- immediately after a successful tools update (old code). Blocking
-- the tools update therefore blocks every history write too. If
-- the tools update is refused, no history row is written.
--
-- The flag lives in site_settings (primary key: key), the table
-- the dashboard already reads with loadSettings. The flag row is
-- created here with value 'off'.
--
-- Apply in the SQL Editor, like migration 01, as Stage 2 of the
-- release sequence. This file lives in supabase/migrations/ and its
-- rollback lives in supabase/migrations-rollback/
-- (00-catalog-write-freeze-rollback.sql).
--
-- DO NOT RUN this file against production without the owner's approval.

begin;

-- ============ Freeze flag ============
-- 'off' means writes are allowed (the normal state). 'on' means the
-- maintenance window is active and every catalog write is refused.
insert into public.site_settings (key, value)
values ('catalog_write_freeze', 'off')
on conflict (key) do nothing;

-- ============ Guard function ============
create or replace function public.catalog_write_freeze_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from public.site_settings
    where key = 'catalog_write_freeze' and value = 'on'
  ) then
    raise exception
      'Catalog writes are frozen during the release maintenance window (catalog_write_freeze is on). No change was saved. Try again after the window ends.'
      using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

-- ============ Guard trigger ============
-- BEFORE, so a refused write never reaches the row and never fires
-- the v3 history trigger. One trigger covers INSERT, UPDATE, and
-- DELETE, which are the three writes the dashboard makes (addTool,
-- saveToolFacts, deleteTool) and the three writes any other client
-- could make.
drop trigger if exists catalog_write_freeze_trigger on public.tools;
create trigger catalog_write_freeze_trigger
before insert or update or delete on public.tools
for each row execute function public.catalog_write_freeze_guard();

commit;

-- Verify with:
--   select value from public.site_settings
--     where key = 'catalog_write_freeze';
--   -- expect 'off'
--   select count(*) from pg_trigger
--     where tgname = 'catalog_write_freeze_trigger';
--   -- expect 1
--   select count(*) from pg_proc
--     where proname = 'catalog_write_freeze_guard';
--   -- expect 1
--
-- Prove the guard refuses a write without changing data (run this
-- while the flag is 'on'; the update is inside a transaction that
-- is rolled back, and the BEFORE trigger raises before any row is
-- touched, so nothing is written either way):
--   begin;
--   update public.tools set last_checked = last_checked
--     where slug = '<a real slug from the catalog>';
--   -- expect ERROR: Catalog writes are frozen during the release
--   -- maintenance window (catalog_write_freeze is on). No change
--   -- was saved.
--   rollback;
--
-- ============ Rollback ============
--
-- See 00-catalog-write-freeze-rollback.sql in this same evidence
-- dir. It drops the trigger and the function and deletes the flag
-- row. Roll it back only as a coordinated step (for example, if
-- the freeze infrastructure itself must come out); switching the
-- flag back to 'off' is the normal way to end a window, not a
-- rollback of this migration.
