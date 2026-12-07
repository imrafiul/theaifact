-- Prepared migration: public form validation (Phase 1, Task 05B, Point 5).
-- FOR SEPARATE APPROVAL. Do NOT apply to production in this task.
-- Run in the Supabase dashboard SQL Editor, paste and Run.
--
-- What it adds (CHECK constraints on the two public-insert tables):
--   newsletter_subscribers: email format (simple format check, not full
--     RFC validation) and email length at most 254 characters.
--   submissions: name non-empty and at most 100 characters, url a valid
--     http(s) address and at most 2048 characters, category at most 100
--     characters, notes at most 2000 characters, created_at not in the
--     future (checked at insert time only; see note below).
--
-- What it does NOT change: no RLS policy, grant, role, default, or
-- trigger is added, removed, or weakened. The public insert policies
-- from Task 04 stay exactly as they are. In particular the submissions
-- policy still requires status = 'pending' and reason IS NULL, and the
-- client no longer sends status, reason, or created_at at all.
--
-- created_at note: the CHECK uses now(), which PostgreSQL evaluates at
-- insert time, so it blocks a future-dated created_at on insert. It
-- does not re-check existing rows as time passes, and it cannot stop a
-- caller from setting created_at to a past time. The stronger fix is a
-- SECURITY DEFINER insert function (or a trigger that forces created_at
-- to now()), which needs its own approval; this CHECK is the practical
-- constraint that can ship in this migration.
--
-- Before applying to production, verify no existing row violates the
-- new checks, or the migration will fail:
--   select count(*) from public.newsletter_subscribers
--     where email is null or char_length(email) > 254
--        or email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$';
--   select count(*) from public.submissions
--     where btrim(name) = '' or char_length(name) > 100
--        or char_length(url) > 2048 or url !~ '^https?://\S+$'
--        or (category is not null and char_length(category) > 100)
--        or (notes is not null and char_length(notes) > 2000)
--        or created_at > now();
-- Idempotent: each constraint is dropped first if it exists, then added.

-- ============ newsletter_subscribers ============
alter table public.newsletter_subscribers
  drop constraint if exists newsletter_email_format;
alter table public.newsletter_subscribers
  add constraint newsletter_email_format
  check (email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$');

alter table public.newsletter_subscribers
  drop constraint if exists newsletter_email_length;
alter table public.newsletter_subscribers
  add constraint newsletter_email_length
  check (char_length(email) <= 254);

-- ============ submissions ============
alter table public.submissions
  drop constraint if exists submissions_name_valid;
alter table public.submissions
  add constraint submissions_name_valid
  check (btrim(name) <> '' and char_length(name) <= 100);

alter table public.submissions
  drop constraint if exists submissions_url_valid;
alter table public.submissions
  add constraint submissions_url_valid
  check (char_length(url) <= 2048 and url ~ '^https?://\S+$');

alter table public.submissions
  drop constraint if exists submissions_category_length;
alter table public.submissions
  add constraint submissions_category_length
  check (category is null or char_length(category) <= 100);

alter table public.submissions
  drop constraint if exists submissions_notes_length;
alter table public.submissions
  add constraint submissions_notes_length
  check (notes is null or char_length(notes) <= 2000);

alter table public.submissions
  drop constraint if exists submissions_created_at_not_future;
alter table public.submissions
  add constraint submissions_created_at_not_future
  check (created_at <= now());

alter table public.newsletter_subscribers
  drop constraint if exists newsletter_created_at_not_future;
alter table public.newsletter_subscribers
  add constraint newsletter_created_at_not_future
  check (created_at <= now());
