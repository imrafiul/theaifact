-- Phase 3 Stage 02: email activation (double opt-in, suppression,
-- send log). Prepared locally 11 December 2026.
-- Apply only under the Stage 02 production activation approval,
-- after a verified backup. Rollback:
-- phase3-stage02-email-activation-rollback.sql (guarded).
--
-- Adds consent state to newsletter_subscribers (existing rows become
-- 'pending', never silently confirmed), an email_suppressions table
-- and an email_sends log with unique idempotency keys.
-- RLS is enabled with no policies (deny by default for anon and
-- authenticated). Only service_role gets table privileges, for the
-- Edge Functions. No grant on tools, price_changes or submissions.

begin;

alter table public.newsletter_subscribers
  add column if not exists status text not null default 'pending',
  add column if not exists consent_source text,
  add column if not exists consent_requested_at timestamptz,
  add column if not exists consent_confirmed_at timestamptz,
  add column if not exists confirmation_token_hash text,
  add column if not exists confirmation_expires_at timestamptz,
  add column if not exists unsubscribe_token_hash text,
  add column if not exists unsubscribed_at timestamptz;

alter table public.newsletter_subscribers
  drop constraint if exists newsletter_status_valid;
alter table public.newsletter_subscribers
  add constraint newsletter_status_valid
  check (status in ('pending', 'confirmed', 'unsubscribed'));

create unique index if not exists newsletter_confirmation_token_idx
  on public.newsletter_subscribers (confirmation_token_hash)
  where confirmation_token_hash is not null;
create unique index if not exists newsletter_unsubscribe_token_idx
  on public.newsletter_subscribers (unsubscribe_token_hash)
  where unsubscribe_token_hash is not null;

create table if not exists public.email_suppressions (
  email text primary key,
  reason text not null default 'unsubscribe',
  created_at timestamptz not null default now()
);

create table if not exists public.email_sends (
  id bigint generated always as identity primary key,
  idempotency_key text not null unique,
  recipient_hash text not null,
  kind text not null check (kind in ('confirmation', 'welcome', 'digest', 'alert')),
  status text not null default 'queued'
    check (status in ('queued', 'sent', 'failed')),
  provider_message_id text,
  error_code text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists email_sends_created_idx
  on public.email_sends (created_at);

alter table public.email_suppressions enable row level security;
alter table public.email_sends enable row level security;
-- No policies on purpose: deny by default. newsletter_subscribers
-- keeps its existing RLS state; this migration adds no policy there.

revoke all on public.email_suppressions from anon, authenticated;
revoke all on public.email_sends from anon, authenticated;

grant select, insert, update on public.newsletter_subscribers to service_role;
grant select, insert, update on public.email_suppressions to service_role;
grant select, insert, update on public.email_sends to service_role;

commit;

-- Verify with:
--   select count(*) from public.newsletter_subscribers where status = 'pending';
--   select has_table_privilege('anon', 'public.email_sends', 'SELECT'); -- f
--   select has_table_privilege('authenticated', 'public.email_suppressions', 'SELECT'); -- f
--   select has_table_privilege('service_role', 'public.email_sends', 'INSERT'); -- t
--   select relrowsecurity from pg_class where relname in ('email_sends', 'email_suppressions'); -- t, t
