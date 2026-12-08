-- Rollback for 03-public-form-validation.sql (Phase 1, Task 05B, Point 5).
-- FOR SEPARATE APPROVAL, together with the migration. Do NOT apply to
-- production in this task. Removes only the CHECK constraints added by
-- that migration. No RLS policy, grant, role, default, or data is
-- touched, and no row inserted while the constraints were in force is
-- removed or changed by this rollback.

alter table public.newsletter_subscribers
  drop constraint if exists newsletter_email_format;
alter table public.newsletter_subscribers
  drop constraint if exists newsletter_email_length;
alter table public.newsletter_subscribers
  drop constraint if exists newsletter_created_at_not_future;

alter table public.submissions
  drop constraint if exists submissions_name_valid;
alter table public.submissions
  drop constraint if exists submissions_url_valid;
alter table public.submissions
  drop constraint if exists submissions_category_length;
alter table public.submissions
  drop constraint if exists submissions_notes_length;
alter table public.submissions
  drop constraint if exists submissions_created_at_not_future;
