-- Guarded rollback for phase3-stage02-email-activation.sql.
-- Refuses to run while any consent, suppression or send evidence
-- exists, so confirmed subscribers and suppression records can never
-- be silently destroyed. Redeploy the previous newsletter-signup
-- function version BEFORE running this, or the opt-in hook will fail
-- (signup itself still succeeds; the hook failure is logged only).

begin;

do $$
begin
  if exists (select 1 from public.newsletter_subscribers
             where status <> 'pending'
                or consent_confirmed_at is not null
                or unsubscribed_at is not null) then
    raise exception 'rollback blocked: subscriber consent state exists';
  end if;
  if exists (select 1 from public.email_suppressions) then
    raise exception 'rollback blocked: suppression records exist';
  end if;
  if exists (select 1 from public.email_sends) then
    raise exception 'rollback blocked: email send log rows exist';
  end if;
end $$;

revoke select, update on public.newsletter_subscribers from service_role;
-- INSERT on newsletter_subscribers predates Stage 02 (migration 05C)
-- and is deliberately kept.
drop table if exists public.email_sends;
drop table if exists public.email_suppressions;
drop index if exists public.newsletter_confirmation_token_idx;
drop index if exists public.newsletter_unsubscribe_token_idx;
alter table public.newsletter_subscribers
  drop constraint if exists newsletter_status_valid,
  drop column if exists status,
  drop column if exists consent_source,
  drop column if exists consent_requested_at,
  drop column if exists consent_confirmed_at,
  drop column if exists confirmation_token_hash,
  drop column if exists confirmation_expires_at,
  drop column if exists unsubscribe_token_hash,
  drop column if exists unsubscribed_at;

commit;
