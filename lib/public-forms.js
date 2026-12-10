// Public form validation and anti-abuse helpers (Phase 1, Task 05B, Point 5).
//
// Pure functions plus the Edge Function client used by both public
// forms (NewsletterBox and submit-a-tool). The forms call the
// Supabase Edge Functions (newsletter-signup, submit-tool) over fetch
// with the publishable anon key. They never insert directly into the
// database and never fall back to localStorage: the Edge Function is
// the only submission path (Task 07, Point 4). The prepared database
// migration enforces the same limits server-side as a backstop.
//
// Limits (single source of truth for the client; see the prepared
// migration 03-public-form-validation.sql for the database side):
//   name 100, email 254, url 2048, category 100, notes 2000 characters.
// Anti-bot measures here are client-side only. Server-side rate
// limiting, honeypot, and time-to-submit checks live in the Edge
// Functions (supabase/functions/).

import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./supabase.js";

export const MAX_NAME_LENGTH = 100;
export const MAX_EMAIL_LENGTH = 254;
export const MAX_URL_LENGTH = 2048;
export const MAX_CATEGORY_LENGTH = 100;
export const MAX_NOTES_LENGTH = 2000;

// Minimum time between the form first rendering and a submit being
// accepted. Faster submits are treated as bots.
export const MIN_SUBMIT_MS = 3000;
// After a completed submit, a second submit inside this window is ignored.
export const SUBMIT_THROTTLE_MS = 5000;

// The one success message shown for a newsletter signup, whether the
// address is new or was already subscribed. Showing a different message
// for a duplicate would let a caller enumerate subscribed addresses.
export const NEWSLETTER_SUCCESS_MESSAGE =
  "Thanks for signing up. Please check your inbox to confirm.";

// ---------- Edge Function client (Task 07, Point 4) ----------
//
// Both public forms submit through the Supabase Edge Functions, never
// through a direct database insert. The URL is built from the existing
// Supabase project URL and the publishable anon key is sent as the
// authorization header, the same key the site already uses. No
// service-role credential is used anywhere in the frontend.
//
// Request shape, newsletter:
//   POST {SUPABASE_URL}/functions/v1/newsletter-signup
//   Headers: Content-Type: application/json,
//     apikey: <publishable anon key>,
//     Authorization: Bearer <publishable anon key>
//   Body: { email, source, honeypot, rendered_at }
// Request shape, tool submission:
//   POST {SUPABASE_URL}/functions/v1/submit-tool
//   Same headers.
//   Body: { name, url, category, notes, honeypot, rendered_at }
// Only the public fields are ever sent. created_at, status, reason,
// and any other privileged field are never included; the server
// strips them too and the database defaults apply.
//
// Response handling (shared by both forms, see callEdgeFunction):
//   200 { ok: true } : success. For the newsletter this is also the
//     response for a duplicate email and for a rate-limited signup,
//     so success here never reveals whether the address was new.
//   400 { ok: false, error } : validation error, show error text.
//   429 { ok: false, error } : rate limit, show the retry message.
//   404 : the function is not deployed yet (or unavailable). Show the
//     unavailable message, never a success. Once the functions are
//     deployed the same code path returns 200 instead; no form change
//     is needed for that transition.
//   500 or anything else : generic error, show the generic message.
//   fetch throws (network failure) : network error message.
// On every failure the form keeps the user input so it can be
// corrected and retried. Nothing is ever written to localStorage and
// no direct database insert is attempted on any path.

export const NEWSLETTER_FUNCTION_NAME = "newsletter-signup";
export const SUBMIT_TOOL_FUNCTION_NAME = "submit-tool";

export function edgeFunctionUrl(functionName) {
  return `${SUPABASE_URL}/functions/v1/${functionName}`;
}

export const NETWORK_ERROR_MESSAGE =
  "Could not reach the server. Please check your connection and try again.";
export const RATE_LIMIT_MESSAGE =
  "Too many attempts. Please try again later.";
export const FUNCTION_UNAVAILABLE_MESSAGE =
  "The form service is not available right now. Please try again later.";
export const GENERIC_FORM_ERROR_MESSAGE =
  "Something went wrong. Please try again.";

// Normalize a render time (Date, ms number, or ISO string) to an ISO
// string for rendered_at. Callers always pass the form render time.
// The fallback to the current time only covers a caller that omitted
// it; the server then treats a too-fresh timestamp as a bot and
// returns generic success without inserting, which is the safe
// direction (no row is created and no false success is stored).
function renderedAtIso(renderedAt) {
  if (renderedAt instanceof Date && !Number.isNaN(renderedAt.getTime())) {
    return renderedAt.toISOString();
  }
  if (typeof renderedAt === "number" && Number.isFinite(renderedAt)) {
    return new Date(renderedAt).toISOString();
  }
  if (typeof renderedAt === "string" && renderedAt) {
    const d = new Date(renderedAt);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return new Date().toISOString();
}

function honeypotValue(honeypot) {
  return typeof honeypot === "string" ? honeypot : "";
}

// Build the exact JSON body sent to the newsletter-signup function.
// Only email, source, honeypot, and rendered_at are included.
export function buildNewsletterRequestBody(email, source, honeypot, renderedAt, turnstileToken = "") {
  return {
    email,
    source: source || null,
    honeypot: honeypotValue(honeypot),
    rendered_at: renderedAtIso(renderedAt),
    turnstile_token: turnstileToken || "",
  };
}

// Build the exact JSON body sent to the submit-tool function. Only
// the four public fields plus honeypot and rendered_at are included.
// Privileged fields are dropped by buildSubmissionPayload and are
// never re-added here. Returns null when the values fail validation.
export function buildSubmissionRequestBody(values, honeypot, renderedAt, turnstileToken = "") {
  const payload = buildSubmissionPayload(values);
  if (!payload) return null;
  return {
    ...payload,
    honeypot: honeypotValue(honeypot),
    rendered_at: renderedAtIso(renderedAt),
    turnstile_token: turnstileToken || "",
  };
}

// Call one public-form Edge Function and translate the HTTP result
// into { ok, status, error }. fetchImpl is an override for tests; the
// production callers pass nothing and the global fetch is used. A
// thrown fetch is a network failure, never a success.
export async function callEdgeFunction(functionName, body, fetchImpl = globalThis.fetch) {
  const url = edgeFunctionUrl(functionName);
  let res;
  try {
    res = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify(body),
    });
  } catch {
    return {
      ok: false,
      status: 0,
      error: NETWORK_ERROR_MESSAGE,
      networkError: true,
    };
  }
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (res.status === 200 && data && data.ok === true) {
    return { ok: true, status: 200 };
  }
  if (res.status === 429) {
    return {
      ok: false,
      status: 429,
      error: RATE_LIMIT_MESSAGE,
      rateLimited: true,
    };
  }
  if (res.status === 404) {
    return {
      ok: false,
      status: 404,
      error: FUNCTION_UNAVAILABLE_MESSAGE,
      unavailable: true,
    };
  }
  if (data && typeof data.error === "string" && data.error) {
    return { ok: false, status: res.status, error: data.error };
  }
  return { ok: false, status: res.status, error: GENERIC_FORM_ERROR_MESSAGE };
}

// Submit a newsletter signup through the Edge Function. Client-side
// validation runs first; an invalid email returns without any fetch.
// options: { honeypot, renderedAt, fetchImpl }.
export async function submitNewsletterViaEdgeFunction(email, source, options = {}) {
  const checked = validateNewsletterEmail(email);
  if (!checked.ok) return { ok: false, status: 400, error: checked.error };
  const body = buildNewsletterRequestBody(
    checked.email,
    source,
    options.honeypot,
    options.renderedAt,
    options.turnstileToken,
  );
  return callEdgeFunction(NEWSLETTER_FUNCTION_NAME, body, options.fetchImpl);
}

// Submit a tool suggestion through the Edge Function. Client-side
// validation runs first; invalid input returns the first field error
// without any fetch. options: { honeypot, renderedAt, fetchImpl }.
export async function submitToolViaEdgeFunction(input, options = {}) {
  const checked = validateSubmission(input);
  if (!checked.ok) {
    return {
      ok: false,
      status: 400,
      error: Object.values(checked.errors)[0],
    };
  }
  const body = buildSubmissionRequestBody(
    checked.values,
    options.honeypot,
    options.renderedAt,
    options.turnstileToken,
  );
  return callEdgeFunction(SUBMIT_TOOL_FUNCTION_NAME, body, options.fetchImpl);
}

export function isValidEmail(raw) {
  if (typeof raw !== "string") return false;
  const s = raw.trim();
  if (!s || s.length > MAX_EMAIL_LENGTH) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

export function isValidHttpUrl(raw) {
  if (typeof raw !== "string") return false;
  const s = raw.trim();
  if (!s || s.length > MAX_URL_LENGTH) return false;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

// Validate a newsletter email. Returns { ok: true, email } with the
// normalized address, or { ok: false, error } with a message for the user.
export function validateNewsletterEmail(raw) {
  const email = (raw || "").trim().toLowerCase();
  if (!email) return { ok: false, error: "Please enter an email address." };
  if (email.length > MAX_EMAIL_LENGTH) {
    return {
      ok: false,
      error: `Email address must be ${MAX_EMAIL_LENGTH} characters or fewer.`,
    };
  }
  if (!isValidEmail(email)) {
    return { ok: false, error: "Please enter a valid email address." };
  }
  return { ok: true, email };
}

// Validate a tool submission. Returns { ok: true, values } with trimmed
// values, or { ok: false, errors } where errors maps field to message.
// The form keeps its values on failure so the user can fix them.
export function validateSubmission(input) {
  const values = {
    name: (input?.name || "").trim(),
    url: (input?.url || "").trim(),
    category: (input?.category || "").trim(),
    notes: (input?.notes || "").trim(),
  };
  const errors = {};
  if (!values.name) {
    errors.name = "Please add the tool name.";
  } else if (values.name.length > MAX_NAME_LENGTH) {
    errors.name = `Tool name must be ${MAX_NAME_LENGTH} characters or fewer.`;
  }
  if (!values.url) {
    errors.url = "Please add the tool's official website.";
  } else if (values.url.length > MAX_URL_LENGTH) {
    errors.url = `Website address must be ${MAX_URL_LENGTH} characters or fewer.`;
  } else if (!isValidHttpUrl(values.url)) {
    errors.url = "Please enter a valid website address starting with http:// or https://.";
  }
  if (values.category.length > MAX_CATEGORY_LENGTH) {
    errors.category = `Category must be ${MAX_CATEGORY_LENGTH} characters or fewer.`;
  }
  if (values.notes.length > MAX_NOTES_LENGTH) {
    errors.notes = `Notes must be ${MAX_NOTES_LENGTH} characters or fewer.`;
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors, values };
  return { ok: true, values };
}

// Build the public fields of a tool submission. Only the four public
// fields are ever included. created_at, status, reason, and any other
// privileged field are never sent: the database defaults status to
// 'pending' and created_at to now(), and the Edge Function strips
// privileged keys too. Extra keys on the input object are dropped,
// not passed through. This payload is sent to the submit-tool Edge
// Function, never inserted directly into the database.
export function buildSubmissionPayload(input) {
  const checked = validateSubmission(input);
  if (!checked.ok) return null;
  const v = checked.values;
  return {
    name: v.name,
    url: v.url,
    category: v.category || null,
    notes: v.notes || null,
  };
}

// Honeypot: a text input hidden from real users that must stay empty.
// A filled value means a bot filled every field. Callers must treat a
// filled honeypot as a silent success (never an error), so the bot gets
// no signal that it was caught.
export function isHoneypotFilled(value) {
  return typeof value === "string" && value.trim() !== "";
}

// Minimum time-to-submit: true when the submit happened too fast after
// the form first rendered to be a human. Callers must treat this as a
// silent success, not an error.
export function isTooFastSubmit(renderedAtMs, nowMs) {
  if (!Number.isFinite(renderedAtMs) || !Number.isFinite(nowMs)) return false;
  return nowMs - renderedAtMs < MIN_SUBMIT_MS;
}

// Submit throttle: true when a submit arrives within the throttle window
// after a completed submit. Callers ignore the repeat submit.
export function isThrottled(lastCompletedAtMs, nowMs) {
  // A last-completed time of 0 (or missing) means no submit has ever
  // completed, so nothing is throttled.
  if (!Number.isFinite(lastCompletedAtMs) || lastCompletedAtMs <= 0) return false;
  if (!Number.isFinite(nowMs)) return false;
  return nowMs - lastCompletedAtMs < SUBMIT_THROTTLE_MS;
}
