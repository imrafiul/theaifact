-- Phase 1, Task 07, Point 5: transactional price history,
-- version 3 (SUPERSEDES 02-price-history-trigger-v2.sql).
--
-- Status: PREPARED ONLY. Do not run this file against production
-- without the user's separate approval, and do not run it without
-- the release sequence. It is NOT applied by this file existing;
-- applying it is a separate, approved release step. Nothing in this
-- task was applied to production, pushed to GitHub, or deployed.
--
-- What changed from v2, and why:
--
-- 1. THE SAME-DAY REVERSAL LIMITATION IS REMOVED. v2 used a unique
--    index on (tool_slug, change_date, md5(normalised change_text))
--    plus a NOT EXISTS guard plus ON CONFLICT DO NOTHING. That
--    design drops the third change in an A to B, B to A, A to B
--    same-day sequence, because the third change text matches the
--    first row of that day. v3 removes all three pieces:
--      (a) the unique index price_changes_one_change_per_day_idx is
--          dropped if it exists (this file drops it, so v3 applies
--          cleanly whether or not v2 was ever applied);
--      (b) the NOT EXISTS guard is gone;
--      (c) the insert is a plain INSERT, with no ON CONFLICT clause.
--    Every genuine change now inserts one row, including a reversal
--    and a repeat of an earlier change on the same day.
--
-- 2. EVENT IDENTITY IS THE ROW IDENTITY, NOT THE CHANGE TEXT. Each
--    history row is identified by its id identity column, a
--    monotonic event sequence. Two rows may legitimately carry the
--    same tool, the same date, and the same change text when the
--    admin genuinely made the same change twice with a reversal in
--    between; they are different events and both are kept.
--
-- 3. IDEMPOTENCY COMES FROM THE OLD/NEW COMPARISON ONLY. The
--    trigger fires on an UPDATE where a tracked price or fact field
--    actually changes (OLD IS DISTINCT FROM NEW, with NULL and ''
--    treated as the same for text fields). If the same change is
--    submitted twice, the second submission finds OLD equal to NEW
--    (the value already changed), so the trigger inserts nothing.
--    A genuine reversal (B to A) IS a change (OLD differs from NEW),
--    so it inserts a row, and a second A to B after that is also a
--    change, so it inserts a row. No additional dedupe guard is
--    added, deliberately: any guard that compares against rows from
--    earlier statements on the same day is exactly what suppressed
--    the third change in v2. The only safe dedupe is the OLD/NEW
--    comparison inside the same statement, and that is already the
--    trigger condition.
--
-- 4. NO HISTORY IS DELETED. This migration deletes no price_changes
--    row and rewrites none. It applies cleanly over the existing 12
--    price-change rows: there is no unique index to build, so no
--    pre-apply duplicate check and no duplicate cleanup are needed.
--    If duplicate historical records are ever found, report them
--    and request approval before deleting anything; do not delete.
--    (The v2 release sequence step that deleted later duplicates
--    before creating the index is removed with v3; see
--    sequence-changes-task07.md.)
--
-- 5. OLD-CLIENT DUPLICATE BEHAVIOR CHANGES, BY DESIGN. v2 rejected
--    a second insert of the same text on the same day with a unique
--    violation (23505), which protected the release window against
--    an old dashboard tab (pre-correction code) inserting its own
--    history row after the trigger row. v3 has no such backstop: an
--    old tab that saves after v3 is applied would write a duplicate
--    row alongside the trigger row. That case is handled by the
--    deployment window instead of by the database: the admin closes
--    all old dashboard tabs before v3 is applied (the maintenance
--    window step already in the release sequence), and the corrected
--    dashboard code (saveToolFacts with no price_changes insert) is
--    the only writer once the deploy lands. A duplicate created by
--    an old tab is detectable after the fact (same tool, date, and
--    text, adjacent ids) and is a reporting matter, not data loss.
--    No write freeze is needed beyond the closed-tabs step, because
--    the trigger is the only writer and the OLD/NEW check makes a
--    repeated identical request insert nothing.
--
-- 6. Everything else is unchanged from v2 (which kept it from v1):
--    change_date is current_date (never last_checked), text fields
--    compare with coalesce(value, '') so NULL and '' count as the
--    same, values are JSON-quoted with to_jsonb, paid_num compares
--    numerically, AFTER UPDATE only, no SECURITY DEFINER, no new
--    grants, no admin UID in this file.
--
-- COORDINATED DASHBOARD CHANGE (done in the Task 05B corrections,
-- same release): saveToolFacts in lib/admin-utils.js no longer
-- inserts into price_changes at all and no longer returns
-- historyWritten / historyError. It makes exactly one write (the
-- tools update). Do not apply this migration without that code
-- change, and do not ship that code change without this migration,
-- or edits would log no history at all. The trigger is the only
-- writer. The trigger cannot add the "(source: ...)" suffix,
-- because the source is a dashboard form field, not a tools column,
-- so trigger-written rows carry no source suffix; deliberate and
-- documented.
--
-- DEPLOYMENT WINDOW: apply v3, then deploy the site code carrying
-- the corrected saveToolFacts, in the same release, with the admin
-- closing all old dashboard tabs first (the maintenance window step
-- in the release sequence). No write freeze is needed beyond that:
-- the trigger is the only writer once the code is deployed, the
-- OLD/NEW check makes a repeated identical request insert nothing,
-- and a failed tool update still writes no history (the trigger
-- runs in the same transaction). If v3 must be rolled back, roll
-- back both halves together (this migration AND the old dashboard
-- code), as with v2.
--
-- DO NOT RUN this file against production without the user's approval.

begin;

-- ============ Remove the v2 dedupe backstop, if it exists ============
-- v2 created this unique index. v3 must not keep it: it is the object
-- that suppressed the third change in a same-day reversal sequence.
-- Dropping an index never fails on duplicate rows, and this statement
-- is a no-op when v2 was never applied (production today).
drop index if exists public.price_changes_one_change_per_day_idx;

-- ============ Trigger function ============

create or replace function public.tools_fact_change_history()
returns trigger
language plpgsql
as $$
declare
  parts text[] := '{}';
  v_text text;
  -- Format one text value the way the old dashboard buildHistoryText
  -- did: JSON quoted, with NULL and '' shown as "(empty)".
  -- to_jsonb(text)::text produces the quoted form, including escaping.
begin
  if coalesce(old.free_detail, '') is distinct from coalesce(new.free_detail, '') then
    parts := array_append(parts, 'Free detail changed from ' || to_jsonb(coalesce(nullif(old.free_detail, ''), '(empty)'))::text || ' to ' || to_jsonb(coalesce(nullif(new.free_detail, ''), '(empty)'))::text);
  end if;
  if coalesce(old.free_short, '') is distinct from coalesce(new.free_short, '') then
    parts := array_append(parts, 'Free (short) changed from ' || to_jsonb(coalesce(nullif(old.free_short, ''), '(empty)'))::text || ' to ' || to_jsonb(coalesce(nullif(new.free_short, ''), '(empty)'))::text);
  end if;
  if coalesce(old.paid_label, '') is distinct from coalesce(new.paid_label, '') then
    parts := array_append(parts, 'First paid plan changed from ' || to_jsonb(coalesce(nullif(old.paid_label, ''), '(empty)'))::text || ' to ' || to_jsonb(coalesce(nullif(new.paid_label, ''), '(empty)'))::text);
  end if;
  if old.paid_num is distinct from new.paid_num then
    parts := array_append(parts, 'First paid price (number) changed from ' || to_jsonb(coalesce(old.paid_num::text, '(empty)'))::text || ' to ' || to_jsonb(coalesce(new.paid_num::text, '(empty)'))::text);
  end if;
  if coalesce(old.comm_status, '') is distinct from coalesce(new.comm_status, '') then
    parts := array_append(parts, 'Commercial use on free changed from ' || to_jsonb(coalesce(nullif(old.comm_status, ''), '(empty)'))::text || ' to ' || to_jsonb(coalesce(nullif(new.comm_status, ''), '(empty)'))::text);
  end if;
  if coalesce(old.comm_label, '') is distinct from coalesce(new.comm_label, '') then
    parts := array_append(parts, 'Commercial label changed from ' || to_jsonb(coalesce(nullif(old.comm_label, ''), '(empty)'))::text || ' to ' || to_jsonb(coalesce(nullif(new.comm_label, ''), '(empty)'))::text);
  end if;
  if coalesce(old.catch_text, '') is distinct from coalesce(new.catch_text, '') then
    parts := array_append(parts, 'Catch changed from ' || to_jsonb(coalesce(nullif(old.catch_text, ''), '(empty)'))::text || ' to ' || to_jsonb(coalesce(nullif(new.catch_text, ''), '(empty)'))::text);
  end if;
  if coalesce(old.best_for, '') is distinct from coalesce(new.best_for, '') then
    parts := array_append(parts, 'Best for changed from ' || to_jsonb(coalesce(nullif(old.best_for, ''), '(empty)'))::text || ' to ' || to_jsonb(coalesce(nullif(new.best_for, ''), '(empty)'))::text);
  end if;
  if array_length(parts, 1) is null then
    return new;
  end if;
  v_text := new.name || ': ' || array_to_string(parts, '; ') || '.';
  -- No dedupe guard beyond the OLD/NEW comparison above. Each genuine
  -- change inserts exactly one row, identified by its id. A repeated
  -- identical submission finds OLD equal to NEW and inserts nothing.
  -- A reversal, and a repeat of an earlier change after a reversal,
  -- are genuine changes and each inserts a row.
  insert into public.price_changes (tool_slug, change_text, change_date)
  values (new.slug, v_text, current_date);
  return new;
end;
$$;

-- ============ Trigger ============

drop trigger if exists tools_fact_change_history_trigger on public.tools;
create trigger tools_fact_change_history_trigger
after update on public.tools
for each row execute function public.tools_fact_change_history();

commit;

-- Verify with:
--   select count(*) from pg_trigger where tgname = 'tools_fact_change_history_trigger';
--   -- expect 1
--   select count(*) from pg_proc where proname = 'tools_fact_change_history';
--   -- expect 1
--   select count(*) from pg_indexes where indexname = 'price_changes_one_change_per_day_idx';
--   -- expect 0 (the v2 dedupe index is gone)
--   select count(*) from public.price_changes;
--   -- expect the count from before the migration (the migration
--   -- writes no history rows; 12 on the live baseline)
--
-- ============ Test (run first, in a transaction, then roll back) ============
--
-- begin;
-- update public.tools set paid_label = 'TEST - do not keep'
--   where slug = 'chatgpt';
-- select change_text, change_date from public.price_changes
--   where change_text like '%TEST - do not keep%' order by id desc limit 1;
-- -- expect exactly one row, dated today.
-- -- Same-day reversal sequence: set paid_label back to its original
-- -- value, then to 'TEST - do not keep' again. Expect one new row
-- -- for the reversal and one more for the repeat, three rows total
-- -- for the three genuine changes.
-- rollback;
--
-- ============ Rollback ============
--
-- drop trigger if exists tools_fact_change_history_trigger on public.tools;
-- drop function if exists public.tools_fact_change_history();
--
-- Rolling back removes the trigger and the function only. History
-- rows stay in price_changes; they are ordinary log rows and are not
-- deleted by the rollback. The v2 dedupe index is NOT restored by the
-- rollback (v2 is superseded). See
-- supabase/migrations-rollback/02-price-history-trigger-v3-rollback.sql,
-- the standalone rollback file. After this rollback, tool edits write no history row at all
-- until the trigger is re-applied or the dashboard's own history
-- insert is restored, so do not roll back without a plan for history
-- logging, and roll back the dashboard code together with it.
