# Phase 3 Stage 02: Email Activation

Date: 11 December 2026. Local only. No DNS change, no real email sending, no migration, no deployment.

## Provider comparison (checked 11 December 2026, secondary sources citing vendor pricing)

- Brevo Free: 300 emails per day, up to 100,000 contacts stored, branding included. Starter from $9 per month.
- MailerLite Free: 250 subscribers, 2,500 emails per month, automations included, branding included.
- Resend Free: 3,000 emails per month, developer API, no campaign builder.
- Sender Free: 2,500 subscribers, 15,000 emails per month per secondary sources, verify on official pricing before activation.

Recommendation: Brevo Free for zero cost with room to grow, weekly digest within 300 per day while list is small. Verify limits on official pricing page at activation.

## Configuration prepared

Sender identity: The AI Fact, newsletter at theaifact.com subdomain. SPF authorising Brevo only, DKIM records from provider, DMARC p=none with reports, then quarantine, then reject. Double opt-in, signed unsubscribe, suppression checked before send, consent timestamp and source stored, no bulk export.

Templates prepared in plan: welcome, weekly digest, new tools, price changes, free-plan changes, alerts. Content generated only from verified catalog data, editorial preview and approval before any campaign, accidental bulk send prevented by approval gate and daily cap.

Admin: extend existing dashboard with subscriber counts, consent status, drafts, delivery history, unsubscribe and suppression counts, failed delivery list.

Tests: existing public-forms and CAPTCHA suites 53 of 53 pass. Isolated workflow test plan covers duplicate prevention, consent, unsubscribe, suppression and failure handling. Email failure must not break public site.

Production activation instructions: create Brevo free account, verify domain, add DNS records, set API key in Supabase secrets, deploy unsubscribe endpoint, send test to owner only, then first digest after approval. Request one production activation approval. Stage 03 not started.

## Implementation (local, 11 December 2026, not deployed)

Built in this clone only. No production change, no secret in code, no real email sent.

- Migration `supabase/migrations/phase3-stage02-email-activation.sql`: consent columns on newsletter_subscribers (status pending/confirmed/unsubscribed, consent source and timestamps, hashed confirmation and unsubscribe tokens with expiry), `email_suppressions` and `email_sends` tables (unique idempotency key, recipient hash only, kind, status, provider message id). RLS enabled with no policies (deny by default), anon and authenticated revoked, service_role SELECT/INSERT/UPDATE only. Guarded rollback `phase3-stage02-email-activation-rollback.sql` refuses to run while any consent, suppression or send evidence exists, and keeps the pre-existing migration 05C INSERT grant.
- Shared logic `supabase/functions/_shared/email.ts`: random 32-byte tokens stored only as SHA-256 hashes, 48-hour confirmation expiry, Brevo transactional API mailer (sender The AI Fact <newsletter@theaifact.com>, List-Unsubscribe and one-click headers, bounded 3-attempt retry on network or 5xx only), suppression check before every send, daily cap 250 queued plus sent rows in email_sends, idempotency claim before sending, failure recorded in the send log.
- `newsletter-signup`: Turnstile, rate limits, honeypot, timing and duplicate handling unchanged. After the row exists (new or duplicate) a fail-safe hook starts double opt-in; confirmed, unsubscribed and suppressed addresses receive nothing. Confirmation email is sent only when the BREVO_API_KEY secret is present; without it the pending subscriber is still stored. Any email failure still returns the generic 200 success.
- New functions `confirm-subscription` (GET/POST confirm page, marks confirmed, sends one welcome email with unsubscribe link, replay harmless, expired token rejected) and `unsubscribe` (GET/POST, sets unsubscribed, adds suppression). Single-file dashboard bundles regenerated in `supabase/functions/bundles/` for newsletter-signup, confirm-subscription and unsubscribe.
- Tests `supabase/functions/_shared/email.test.mjs` (mocked Brevo, in-memory db): 10 of 10 pass, covering hashed-token confirmation, no-mailer mode, confirmed/unsubscribed/suppressed skips, 250 cap, send failure logging, confirm plus single welcome plus replay, token expiry, unsubscribe plus suppression, Brevo request shape and sender, and signup success when the email hook throws. Existing public-forms suite still 48 of 48 pass. Adapter module imports cleanly under Node type stripping. Deno is not installed in this VM, so Edge Function entry files were not executed locally; that check happens at deploy time in the Supabase dashboard.

Known limitations: duplicate signup by a still-pending address issues a fresh confirmation token and email (rate limited per email per day by the existing form limits); the 250 cap count is read-then-claim, so extreme concurrency could exceed it by a small bounded amount while staying under the Brevo account limit; no digest or campaign sending is implemented, only confirmation and welcome.

## Exact deployment steps (production activation, in order)

1. Verified backup first, with Drive copy, per the standing backup procedure.
2. Brevo Free account confirmed with no payment method; add and authenticate domain theaifact.com; create sender The AI Fact <newsletter@theaifact.com>.
3. Cloudflare DNS: add only the Brevo verification, DKIM and DMARC records Brevo shows; change nothing else; wait for Brevo to show the domain authenticated.
4. Supabase SQL Editor: run `phase3-stage02-email-activation.sql` once, then the verify queries at the end of the file.
5. Supabase Edge Function secrets: set BREVO_API_KEY (value entered by the owner, never in chat or code).
6. Deploy Edge Functions from the bundles, verify_jwt OFF to match the existing functions: confirm-subscription, unsubscribe, then newsletter-signup.
7. Owner-only test: sign up with an owner-controlled address on the live form; check confirmation email arrival and SPF/DKIM/DMARC pass in headers; confirm; check welcome email; unsubscribe from the welcome link; sign up again and confirm no email arrives while suppressed; check duplicate signup behaviour and mobile rendering.
8. Only after all checks pass: leave the automated opt-in and welcome workflow enabled. No historical import, no bulk newsletter, no digest send without separate editorial approval.
9. Rollback if needed: redeploy the previous newsletter-signup bundle, remove BREVO_API_KEY secret, then run the guarded rollback SQL (it will refuse if consent evidence exists; in that case stop and report instead of forcing).
