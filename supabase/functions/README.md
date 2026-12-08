# Supabase Edge Functions: public forms

Phase 1, Task 05B, Point 5 corrections. Two public endpoints that
replace the direct browser inserts from the newsletter and
submit-a-tool forms. Nothing here is deployed yet. Deploy only after
the prepared migration
`05-restrict-public-inserts-to-edge-functions.sql` is approved, and
apply that migration only after the functions are deployed and
verified (see the migration header for the order).

## Functions

- `newsletter-signup`: `POST /newsletter-signup`, body
  `{ email, source, honeypot, rendered_at }`. Inserts one row into
  `newsletter_subscribers`. A duplicate email returns the same
  `200 { ok: true }` as a new signup.
- `submit-tool`: `POST /submit-tool`, body
  `{ name, url, category, notes, honeypot, rendered_at }`. Inserts one
  row into `submissions` with status `pending` by database default.

Shared logic lives in `_shared/public-forms-server.ts` (validation,
honeypot, minimum 3-second time-to-submit, rate-limit checks,
responses). The database adapter in `_shared/supabase-adapter.ts`
talks to PostgREST over fetch with the server-side credential. There
is no npm dependency to install.

## Credential approach (chosen)

The functions insert with the **server-side service_role credential**,
held as Edge Function secrets (`SUPABASE_URL` and
`SUPABASE_SERVICE_ROLE_KEY`), set in the Supabase dashboard under
Edge Functions secrets. The credential never appears in frontend
code, in this repository, or in any document.

This is the design doc's recommended approach, and it is what makes
migration 05 possible: the service_role key bypasses Row Level
Security, so the public INSERT policies on `newsletter_subscribers`
and `submissions` can be dropped and the anon INSERT grant revoked
without breaking the functions. If the anon-key variant were used
instead, a direct caller could still insert and migration 05 could
not be applied. Do not apply migration 05 while any client still
inserts directly.

Optional secret: `FORM_RATE_LIMIT_SALT`. Rate-limit keys are
SHA-256 hashes of the IP or email. Without a salt the hash is still
one-way, but short inputs such as IPv4 addresses are
brute-forceable, so setting a salt is recommended. The salt is never
logged or returned.

## Rate limits

- Newsletter: at most 5 signups per IP per hour, at most 3 signups
  for the same email per day. A hit returns generic `200 { ok: true }`.
- Submissions: at most 10 per IP per hour. A hit returns
  `429 { ok: false, error: "Please try again later." }`.

Counting uses `public.form_rate_limits` and the SECURITY DEFINER
function `public.check_form_rate_limit`, both created by migration
05. The function increments atomically and deletes rows older than
24 hours on each call. Only hashes are stored, never a raw IP or
email address.

## Responses

- Success: `200 { ok: true }`. No row IDs, no counts, no "already
  subscribed" wording.
- Invalid input: `400 { ok: false, error }`.
- Rate-limited submission: `429 { ok: false, error: "Please try again later." }`.
- Server error: `500 { ok: false, error: "Something went wrong. Please try again." }`.
  Database error text is never returned.
- A filled honeypot, or a missing, unparseable, or too-fast
  `rendered_at`, returns generic `200 { ok: true }` with no insert
  and no log entry.

## Honeypot and CAPTCHA limits

A honeypot only catches bots that fill every field. It does not
stop a bot that leaves the field empty, a human-driven spam farm,
or a targeted script that mimics a real submit (including a real
3-second wait). The minimum time-to-submit has the same limit: any
bot can wait. Neither measure proves the caller is human. A CAPTCHA
(such as Turnstile or hCaptcha) would add a proof-of-human check
that a script cannot fake by waiting, at the cost of a third-party
service and a small friction for real users. No CAPTCHA is added
here and no paid service is used; it remains a follow-up with its
own approval.

## Deploy (after approval, not done here)

```sh
supabase link --project-ref grtryeptmwyxidomvzzi
supabase secrets set SUPABASE_URL=https://grtryeptmwyxidomvzzi.supabase.co
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=<service_role key from the dashboard>
supabase secrets set FORM_RATE_LIMIT_SALT=<random string, optional but recommended>
supabase functions deploy newsletter-signup
supabase functions deploy submit-tool
```

## Verify after deploy (before applying migration 05)

```sh
# Valid signup (replace the URL with the deployed function URL).
curl -s -X POST https://grtryeptmwyxidomvzzi.supabase.co/functions/v1/newsletter-signup \
  -H "Content-Type: application/json" \
  -d '{"email":"verify@example.com","source":"manual-check","honeypot":"","rendered_at":"2020-01-01T00:00:00.000Z"}'
# Expect: {"ok":true}. The rendered_at above is old on purpose, so
# the 3-second check passes. A fresh timestamp under 3 seconds old
# must also return {"ok":true} but insert nothing.
```

Then check, in order: valid signup, duplicate signup (same generic
`{"ok":true}`), invalid email (400), honeypot (generic success, no
row), too-fast submit (generic success, no row), valid submission,
approved-status bypass attempt (row stored pending, no status or
reason from the request), and the rate limits. Only after all of
that passes, apply migration 05, then confirm a direct anon insert
is denied while the functions still insert.

## Local tests (no deploy, no production)

```sh
export PATH="$HOME/.deno/bin:$PATH"
deno test supabase/functions/_shared/public-forms-server.test.ts
```

The full isolated test, including the real PostgreSQL fixture, the
migration, and the rollback, is in the Point 5 evidence directory:
`~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task05b-corrections-2026-12-04/point5/run-isolated-point5-test.sh`.

## Client switch (done in Task 07, Point 4)

The forms now call the endpoints. `lib/newsletter.js` (`saveSignup`)
and `app/submit-a-tool/page.jsx` use `fetch` to the endpoints
through the shared client in `lib/public-forms.js`
(`submitNewsletterViaEdgeFunction`, `submitToolViaEdgeFunction`,
`callEdgeFunction`), keeping the client-side validation, honeypot,
minimum-time, and throttle checks as the first line of defence.

- No direct database insert remains in either form path: the old
  `supabase.from("newsletter_subscribers").insert(...)` and
  `supabase.from("submissions").insert(...)` calls are removed. The
  admin dashboard's direct inserts are a different path and are
  untouched.
- No localStorage fallback remains. The old fallback saved the
  address or suggestion in the browser and reported success when the
  data was only saved locally; that path is removed. A failed request
  now shows an error and keeps the typed input so the user can retry.
  This supersedes the design doc line that said the localStorage
  fallback stays: Task 07 Point 4 ordered its removal.
- The forms use only the publishable anon key and the public Edge
  Function URL. No service-role credential appears in frontend code.
- If an endpoint returns 404 (the functions are not deployed yet),
  the form shows a clear "not available" error and keeps the input;
  it never reports a success. Once the functions are deployed the
  same code path returns 200 and the forms work with no further
  change.

The release order is still: deploy functions, verify, switch clients,
verify again, then apply migration 05. The switch step is now done
and verified in isolation; migration 05 remains PREPARED ONLY and
must not be applied until the deployed functions are verified live.
