// Newsletter signup through the newsletter-signup Edge Function
// (Phase 1, Task 07, Point 4: the form switch).
//
// The signup is sent with fetch to the public Edge Function URL built
// from the Supabase project URL, with the publishable anon key as the
// authorization header. There is no direct database insert in this
// file and no localStorage fallback of any kind.
//
// What was removed, and why:
// - The old saveSignup inserted directly with
//   supabase.from("newsletter_subscribers").insert(...). That path is
//   gone. The Edge Function is the only submission path.
// - The old saveLocal localStorage fallback saved the address in the
//   browser and returned { ok: true } when Supabase was unreachable,
//   so the form reported a successful subscription when the data was
//   only saved locally. That path is gone. A failed request now
//   returns { ok: false, error } and the form shows an error and keeps
//   the typed address, so the user can retry. Nothing is ever written
//   to localStorage from this file.
//
// Anti-enumeration (Task 05B, Point 5, unchanged): the server returns
// the SAME generic 200 { ok: true } for a duplicate email as for a
// new subscription, so the caller cannot tell from the return value
// whether the address was already subscribed. The form shows the same
// generic success message for both cases; there is no "already
// subscribed" message anywhere in this flow.

import {
  submitNewsletterViaEdgeFunction,
  validateNewsletterEmail,
} from "./public-forms.js";

export function normalizeEmail(email) {
  return (email || "").trim().toLowerCase();
}

export function validEmail(email) {
  return validateNewsletterEmail(email).ok;
}

// options: { honeypot, renderedAt, fetchImpl }. fetchImpl is an
// override for tests; production callers pass only (email, source)
// or (email, source, { honeypot, renderedAt }).
// Returns { ok: true, status: 200 } on success, or
// { ok: false, status, error } on any failure. A failure never
// reports a success and never stores the address anywhere.
export async function saveSignup(email, source, options = {}) {
  return submitNewsletterViaEdgeFunction(email, source, options);
}
