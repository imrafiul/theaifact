# Phase 2 Task 07: CAPTCHA and Global Abuse Protection

Status: local implementation and isolated testing complete. No production
migration, deployment or configuration change has been made. Separate
production approval is required.

## Implementation

- Cloudflare Turnstile widget on Tool Submission and Newsletter forms,
  flexible size for mobile, action set per endpoint.
- Mandatory server-side verification in both Supabase Edge Functions:
  authenticity, hostname (theaifact.com, www.theaifact.com), expected
  action, and challenge age within 5 minutes.
- Secret key only in Edge Function secrets. Site key is public.
- Fail closed: missing token 400, invalid or replayed token 400,
  verification unavailable or outage 503. Nothing is inserted.
- Atomic replay deduplication: SHA-256 token hash claimed through
  claim_captcha_token RPC with primary-key conflict handling. Raw
  tokens and raw IP addresses are never stored.
- Existing per-IP and per-email limits preserved.

## Proposed global limits

Legitimate volume is a few submissions per day and zero newsletter
subscribers at Task 06 close, so these ceilings sit far above real
traffic while bounding distributed spam per endpoint independently:

- submit-tool: 60 per hour global, then HTTP 429.
- newsletter-signup: 100 per hour global, then HTTP 429.
- One endpoint exhausting its limit does not affect the other endpoint
  or unrelated website functionality.
- Retention: rate-limit rows cleaned after 24 hours by the existing
  function; token claims expire after 10 minutes and are deleted on
  each claim call.

## Estimated operating cost

Turnstile Free: $0. Existing Supabase Free and Vercel Hobby: $0 added.
No paid service is required.

## Migration and rollback

- Migration: supabase/migrations/task07-captcha-global-abuse.sql
  SHA-256 0028560b4a347d47764c80adc8d53e2ad6203289fe1540b445fac31761524fe0
  Adds global scope, captcha_token_claims table with RLS and no client
  grants, claim RPC for service_role only, backup_reader SELECT.
- Rollback: supabase/migrations/task07-captcha-global-abuse-rollback.sql
  SHA-256 de8e4f29efcd8834d1090bbfe97e938215078a203a1600d01fb1881a0592dc22
  Deploy Edge Functions without CAPTCHA first, then run rollback.
- Backup verification expectations updated for the new table and
  function.

## Test evidence

Isolated synthetic tests, mocked verifier, 5 of 5 pass:
valid token accepted; missing, invalid, expired, wrong hostname and
wrong action rejected with no insert; concurrent replay allows exactly
one insert; global limit returns 429 for both endpoints; verification outage returns 503. Direct database access
remains blocked by existing RLS and revoked client grants, unchanged.

## Production activation plan

1. Owner creates free Turnstile widget for theaifact.com hostnames.
2. Set NEXT_PUBLIC_TURNSTILE_SITE_KEY in Vercel and
   TURNSTILE_SECRET_KEY in Supabase Edge Function secrets.
3. Fresh verified backup, then apply migration SQL.
4. Deploy both Edge Functions, then website forms.
5. Verify legitimate submission, invalid token rejection, global
   limits, catalog 673 tools and sitemap 1,403 URLs.
6. Post-deployment backup with new schema.

## Task 06 release record

- GitHub final commit c3aa8469a43ec020f6842faa5a0863ff5cd0ca43.
- Vercel production deployment ID 3XkvwMjHSJHzabDWTRXxcUDeMDLS,
  Ready, Production Current, created 10 December 2026 13:40 Asia/Dhaka.
- backup_reader sequence grant on submission_review_history_id_seq is
  SELECT only, read-only, required for pg_dump. No write privilege.

## Final deployment readiness evidence

- Isolation database test with Supabase-style default grants: history
  claim table ACL is postgres full plus backup_reader SELECT only.
  Anonymous TRUNCATE denied, authenticated RPC execution denied,
  service_role claim returns true then false on replay.
- 20 concurrent global increments produced exactly count 20.
- Invalid tokens are rejected before global quota increment and before
  token claim storage, so invalid-token floods consume no legitimate
  quota and create no rows. Claims expire in 10 minutes.
- Actual dump and restore of the new schema in isolation verified:
  1 claim row and global count 20 restored. Rollback passed.
- Coordinated activation: create widget and set keys first, apply
  migration, deploy Edge Functions, deploy website immediately after.
  No CAPTCHA bypass window is introduced; forms may briefly return
  verification errors between function and website deployment, so do
  both in one short window.

## Creating the free Turnstile widget

1. Cloudflare dashboard, Turnstile, Add widget.
2. Name: theaifact. Hostnames: theaifact.com and www.theaifact.com.
3. Widget mode: Managed. Create.
4. Copy Site Key into Vercel environment variable
   NEXT_PUBLIC_TURNSTILE_SITE_KEY for Production.
5. Copy Secret Key directly into Supabase Edge Function secret
   TURNSTILE_SECRET_KEY. Never paste it in chat, code or reports.
