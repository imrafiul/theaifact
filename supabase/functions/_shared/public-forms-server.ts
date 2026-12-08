// Shared server-side logic for the two public-form Edge Functions
// (Phase 1, Task 05B, Point 5 corrections).
//
// This module is pure logic: no Supabase client, no network, no Deno
// server. The Edge Function entry files adapt a Request to these
// handlers and supply a FormDb adapter. Tests import this file
// directly with a fake adapter, so no credential is needed to test.
//
// Rules (same as the client in lib/public-forms.js and the prepared
// migration 03-public-form-validation.sql):
//   name 100, email 254, URL 2048, category 100, notes 2000, source 100.
//   Minimum time-to-submit 3000 ms from rendered_at.
// Rate limits (design doc server-endpoint-design.md):
//   newsletter: at most 5 signups per IP per hour, at most 3 signups
//   for the same email per day. Submissions: at most 10 per IP per hour.
//   Counted by the database function check_form_rate_limit, which
//   increments atomically and deletes rows older than 24 hours.
//   IPs and emails are stored only as SHA-256 hex hashes, never raw.
//
// Responses (exactly per the design doc):
//   success: 200 { ok: true }. No row IDs, no counts, no "already
//   subscribed" wording. A duplicate newsletter email returns the
//   same 200 { ok: true } as a new signup.
//   invalid input: 400 { ok: false, error }.
//   rate-limited submission: 429 { ok: false, error: "Please try again later." }.
//   rate-limited newsletter: 200 { ok: true } (generic, so the limit
//   cannot be used to probe whether an address is being signed up).
//   server error: 500 { ok: false, error: "Something went wrong. Please try again." }.
//   Never return database error text.
//
// Bot handling: a filled honeypot, or a missing, unparseable, or
// too-fast rendered_at, returns the generic 200 success without
// inserting and without logging the payload, so a bot gets no signal.
// Note the deliberate difference from the client helper
// isTooFastSubmit, which returns false for a missing timestamp: on
// the server a missing timestamp is treated as a bot, because a
// scripted caller could otherwise skip the check by omitting the
// field. This matches the design doc.
//
// Privileged fields: the handlers read only the public fields from
// the request body. created_at, status, reason, and any other extra
// key are never read and never passed to the insert. The database
// defaults apply (status 'pending', created_at now()).

export const MAX_NAME_LENGTH = 100;
export const MAX_EMAIL_LENGTH = 254;
export const MAX_URL_LENGTH = 2048;
export const MAX_CATEGORY_LENGTH = 100;
export const MAX_NOTES_LENGTH = 2000;
export const MAX_SOURCE_LENGTH = 100;
export const MIN_SUBMIT_MS = 3000;

// Maximum request body size, 16 KiB. Enforced on the actual received
// bytes in readJsonBody, before any parsing or database operation.
// The longest legitimate submission is bounded by the field limits
// (name 100, url 2048, category 100, notes 2000) plus the small fixed
// fields, so a valid maximum-length body is well under this cap.
export const MAX_REQUEST_BODY_BYTES = 16384;

// The only origins allowed to read Edge Function responses from a
// browser. Never reflect an arbitrary Origin header and never use a
// wildcard. CORS is not authentication or bot protection: it only
// controls whether a browser page from a given origin may read the
// response. Every request is still validated, rate-limited, and
// fail-closed whatever the Origin header says.
export const ALLOWED_ORIGINS: readonly string[] = [
  "https://theaifact.com",
  "https://www.theaifact.com",
];

// Headers the frontend actually sends (lib/public-forms.js):
// Content-Type: application/json, apikey, Authorization: Bearer.
// x-client-info is allowed too because the Supabase client always
// sends it and a future client switch must not break the preflight.
export const ALLOWED_CORS_HEADERS =
  "authorization, x-client-info, apikey, content-type";

export const NEWSLETTER_IP_LIMIT_PER_HOUR = 5;
export const NEWSLETTER_EMAIL_LIMIT_PER_DAY = 3;
export const SUBMISSION_IP_LIMIT_PER_HOUR = 10;

export const GENERIC_SUCCESS = { ok: true } as const;
export const RATE_LIMITED_SUBMISSION = {
  ok: false,
  error: "Please try again later.",
} as const;
export const SERVER_ERROR = {
  ok: false,
  error: "Something went wrong. Please try again.",
} as const;

export type JsonResponse = { status: number; body: Record<string, unknown> };

// Minimal database surface the handlers need. The production adapter
// (supabase-adapter.ts) implements this over fetch to PostgREST and
// the check_form_rate_limit RPC, using the server-side credential
// held as an Edge Function secret. Tests supply a fake.
export interface FormDb {
  insertNewsletter(row: { email: string; source: string | null }): Promise<
    { ok: true } | { ok: false; code?: string }
  >;
  insertSubmission(row: {
    name: string;
    url: string;
    category: string | null;
    notes: string | null;
  }): Promise<{ ok: true } | { ok: false; code?: string }>;
  // Atomically increments the counter for this window and returns
  // true when the new count is within the limit.
  checkRateLimit(args: {
    endpoint: "newsletter-signup" | "submit-tool";
    scope: "ip" | "email";
    keyHash: string;
    windowStart: Date;
    limit: number;
  }): Promise<boolean>;
}

// Logger type. The default logs server-side only. Honeypot and
// too-fast requests are never logged at all, so a bot payload is
// never written to a log.
export type Logger = (message: string) => void;
const noopLogger: Logger = () => {};

export function isValidEmail(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const s = raw.trim();
  if (!s || s.length > MAX_EMAIL_LENGTH) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

export function isValidHttpUrl(raw: unknown): raw is string {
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

// SHA-256 hex of a value, with an optional salt. The salt comes from
// the FORM_RATE_LIMIT_SALT Edge Function secret when set. Without a
// salt the hash is still one-way, but a short input space such as
// IPv4 addresses is brute-forceable, so setting the salt is
// recommended. Never log or return the raw value or the salt.
export async function sha256Hex(value: string, salt = ""): Promise<string> {
  const data = new TextEncoder().encode(salt + value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// Client IP for rate limiting, from the headers the Supabase
// gateway supplies. Only cf-connecting-ip is spoof-proof: Cloudflare
// terminates the TCP socket at the edge and strips and overwrites it
// with the real remote address, whatever the caller sent. x-real-ip
// is populated by the gateway (Kong) and is generally accurate.
// x-forwarded-for is NOT trustworthy: the gateway preserves any
// client-supplied value and appends the real IP to the right, so its
// first entry is the spoofed value and its last entry is a shared
// gateway egress IP. It is used only as a last resort when neither
// protected header is present, and the resulting IP limit is
// best-effort, not strong bot protection. The per-email newsletter
// limit (the email is the key) is the reliable control; the IP limit
// alone must never be presented as reliable abuse protection. Only
// the hash of the result is ever stored; the raw address is never
// logged.
export function clientIp(headers: Headers): string {
  const cf = headers.get("cf-connecting-ip");
  if (cf && cf.trim()) return cf.trim();
  const real = headers.get("x-real-ip");
  if (real && real.trim()) return real.trim();
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0].trim();
    if (first) return first;
  }
  return "unknown";
}

export function isAllowedOrigin(origin: string | null): boolean {
  return origin !== null && ALLOWED_ORIGINS.includes(origin);
}

// CORS headers for a normal (non-preflight) response. Always includes
// Vary: Origin. Access-Control-Allow-Origin is set only for an allowed
// origin; unapproved origins get no allow header, so the browser
// blocks the page from reading the response.
export function corsHeadersFor(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = { "Vary": "Origin" };
  if (isAllowedOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin as string;
  }
  return headers;
}

// CORS headers for an OPTIONS preflight response. Allowed origins get
// the full set; unapproved origins get Vary only and no allow header,
// so the browser blocks the actual request.
export function corsPreflightHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = { "Vary": "Origin" };
  if (isAllowedOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin as string;
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = ALLOWED_CORS_HEADERS;
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}

export function jsonResponseWithCors(
  status: number,
  body: Record<string, unknown>,
  origin: string | null,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeadersFor(origin) },
  });
}

export type BodyReadResult =
  | { ok: true; body: unknown }
  | { ok: false; status: number; error: string };

// Read the request body with a hard cap on the ACTUAL received bytes,
// not only on Content-Length (a chunked request has none). A
// Content-Length above the cap is rejected before reading anything.
// The body is streamed and counted, so a chunked transfer is capped
// the same way. Returns 413 when the received body exceeds
// MAX_REQUEST_BODY_BYTES, 415 for a missing or non-JSON content type,
// and 400 for malformed JSON. The cap is enforced before any parsing
// or database operation.
export async function readJsonBody(req: Request): Promise<BodyReadResult> {
  const contentType = req.headers.get("content-type");
  const media = contentType === null
    ? ""
    : contentType.split(";")[0].trim().toLowerCase();
  if (media !== "application/json") {
    return { ok: false, status: 415, error: "Unsupported content type." };
  }
  const contentLength = req.headers.get("content-length");
  if (contentLength !== null) {
    const n = Number(contentLength);
    if (Number.isFinite(n) && n > MAX_REQUEST_BODY_BYTES) {
      return { ok: false, status: 413, error: "Request body too large." };
    }
  }
  const reader = req.body?.getReader();
  if (!reader) {
    return { ok: false, status: 400, error: "Request body is required." };
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > MAX_REQUEST_BODY_BYTES) {
        try {
          await reader.cancel();
        } catch {
          // Ignore: the stream is already over the cap.
        }
        return { ok: false, status: 413, error: "Request body too large." };
      }
      chunks.push(value);
    }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let text: string;
  try {
    text = new TextDecoder().decode(bytes);
  } catch {
    return { ok: false, status: 400, error: "Request body is not valid UTF-8." };
  }
  try {
    return { ok: true, body: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, error: "Request body is not valid JSON." };
  }
}

function startOfHour(date: Date): Date {
  const d = new Date(date);
  d.setUTCMinutes(0, 0, 0);
  return d;
}

function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

function isHoneypotFilled(value: unknown): boolean {
  return typeof value === "string" && value.trim() !== "";
}

// Missing, unparseable, future, or under 3 seconds: treated as a bot.
function isBotTiming(renderedAt: unknown, nowMs: number): boolean {
  if (typeof renderedAt !== "string" && typeof renderedAt !== "number") {
    return true;
  }
  const renderedMs = Date.parse(String(renderedAt));
  if (!Number.isFinite(renderedMs)) return true;
  return nowMs - renderedMs < MIN_SUBMIT_MS;
}

function badRequest(error: string): JsonResponse {
  return { status: 400, body: { ok: false, error } };
}

export interface HandlerOptions {
  now?: Date;
  salt?: string;
  log?: Logger;
}

function optionsWithDefaults(options: HandlerOptions): {
  now: Date;
  salt: string;
  log: Logger;
} {
  return {
    now: options.now ?? new Date(),
    salt: options.salt ?? "",
    log: options.log ?? noopLogger,
  };
}

// Deno.serve handler for one public-form Edge Function. Owns the
// transport layer so both entry files behave identically: method
// gating (POST and OPTIONS only), CORS for the allowed origins only,
// the 16 KiB body-size cap on actual received bytes, content-type
// and JSON validation, and the adapter setup. The form handler owns
// validation, honeypot, rate limiting, and the insert. getDb may
// throw when a secret is missing; that returns the generic 500, never
// a secret or a detail.
export function createPublicFormHandler(
  handle: (
    body: unknown,
    headers: Headers,
    db: FormDb,
    options: HandlerOptions,
  ) => Promise<JsonResponse>,
  getDb: () => FormDb,
  options: { salt?: string; log?: Logger } = {},
): (req: Request) => Promise<Response> {
  return async (req: Request) => {
    const origin = req.headers.get("Origin");
    if (req.method === "OPTIONS") {
      // Preflight: allowed origins get the CORS headers; unapproved
      // origins get 403 with no CORS headers, so the browser blocks
      // the actual request. This is not authentication: a non-browser
      // caller is unaffected by CORS, and the POST path still
      // validates and rate-limits every caller.
      if (!isAllowedOrigin(origin)) {
        return new Response(
          JSON.stringify({ ok: false, error: "Origin not allowed." }),
          {
            status: 403,
            headers: { "Content-Type": "application/json", "Vary": "Origin" },
          },
        );
      }
      return new Response(null, {
        status: 200,
        headers: { ...corsPreflightHeaders(origin) },
      });
    }
    if (req.method !== "POST") {
      return jsonResponseWithCors(
        405,
        { ok: false, error: "Method not allowed." },
        origin,
      );
    }
    const read = await readJsonBody(req);
    if (!read.ok) {
      return jsonResponseWithCors(
        read.status,
        { ok: false, error: read.error },
        origin,
      );
    }
    let db: FormDb;
    try {
      db = getDb();
    } catch {
      return jsonResponseWithCors(500, { ...SERVER_ERROR }, origin);
    }
    const result = await handle(read.body, req.headers, db, {
      salt: options.salt ?? "",
      log: options.log ?? noopLogger,
    });
    return jsonResponseWithCors(result.status, result.body, origin);
  };
}

// POST /newsletter-signup with body { email, source, honeypot, rendered_at }.
// Extra keys (created_at, status, reason, or anything else) are ignored.
export async function handleNewsletterSignup(
  body: unknown,
  headers: Headers,
  db: FormDb,
  options: HandlerOptions = {},
): Promise<JsonResponse> {
  const { now, salt, log } = optionsWithDefaults(options);
  const input = (body ?? {}) as Record<string, unknown>;

  // Bot checks first, before validation, and silent: generic success,
  // no insert, no log entry, so the caller learns nothing.
  if (isHoneypotFilled(input.honeypot) || isBotTiming(input.rendered_at, now.getTime())) {
    return { status: 200, body: { ...GENERIC_SUCCESS } };
  }

  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  if (!email) return badRequest("Please enter an email address.");
  if (email.length > MAX_EMAIL_LENGTH) {
    return badRequest(`Email address must be ${MAX_EMAIL_LENGTH} characters or fewer.`);
  }
  if (!isValidEmail(email)) {
    return badRequest("Please enter a valid email address.");
  }
  const source = typeof input.source === "string" ? input.source.trim() : "";
  if (source.length > MAX_SOURCE_LENGTH) {
    return badRequest(`Source must be ${MAX_SOURCE_LENGTH} characters or fewer.`);
  }

  try {
    const ipHash = await sha256Hex(clientIp(headers), salt);
    const emailHash = await sha256Hex(email, salt);
    const ipAllowed = await db.checkRateLimit({
      endpoint: "newsletter-signup",
      scope: "ip",
      keyHash: ipHash,
      windowStart: startOfHour(now),
      limit: NEWSLETTER_IP_LIMIT_PER_HOUR,
    });
    if (!ipAllowed) return { status: 200, body: { ...GENERIC_SUCCESS } };
    const emailAllowed = await db.checkRateLimit({
      endpoint: "newsletter-signup",
      scope: "email",
      keyHash: emailHash,
      windowStart: startOfDay(now),
      limit: NEWSLETTER_EMAIL_LIMIT_PER_DAY,
    });
    if (!emailAllowed) return { status: 200, body: { ...GENERIC_SUCCESS } };

    const result = await db.insertNewsletter({
      email,
      source: source || null,
    });
    if (result.ok) return { status: 200, body: { ...GENERIC_SUCCESS } };
    // Unique violation: already subscribed. Same generic success as a
    // new signup, so the caller cannot enumerate subscribers.
    if (result.code === "23505") {
      return { status: 200, body: { ...GENERIC_SUCCESS } };
    }
    log(`newsletter-signup insert failed with code ${result.code ?? "unknown"}`);
    return { status: 500, body: { ...SERVER_ERROR } };
  } catch (err) {
    // Log the error class server-side only, never the payload and
    // never database error text to the caller.
    log(`newsletter-signup error: ${err instanceof Error ? err.name : "unknown"}`);
    return { status: 500, body: { ...SERVER_ERROR } };
  }
}

// POST /submit-tool with body { name, url, category, notes, honeypot, rendered_at }.
// Extra keys (created_at, status, reason, or anything else) are ignored.
export async function handleSubmitTool(
  body: unknown,
  headers: Headers,
  db: FormDb,
  options: HandlerOptions = {},
): Promise<JsonResponse> {
  const { now, salt, log } = optionsWithDefaults(options);
  const input = (body ?? {}) as Record<string, unknown>;

  // Bot checks first, before validation, and silent: generic success,
  // no insert, no log entry, so the caller learns nothing.
  if (isHoneypotFilled(input.honeypot) || isBotTiming(input.rendered_at, now.getTime())) {
    return { status: 200, body: { ...GENERIC_SUCCESS } };
  }

  const name = typeof input.name === "string" ? input.name.trim() : "";
  const url = typeof input.url === "string" ? input.url.trim() : "";
  const category = typeof input.category === "string" ? input.category.trim() : "";
  const notes = typeof input.notes === "string" ? input.notes.trim() : "";
  if (!name) return badRequest("Please add the tool name.");
  if (name.length > MAX_NAME_LENGTH) {
    return badRequest(`Tool name must be ${MAX_NAME_LENGTH} characters or fewer.`);
  }
  if (!url) return badRequest("Please add the tool's official website.");
  if (url.length > MAX_URL_LENGTH) {
    return badRequest(`Website address must be ${MAX_URL_LENGTH} characters or fewer.`);
  }
  if (!isValidHttpUrl(url)) {
    return badRequest("Please enter a valid website address starting with http:// or https://.");
  }
  if (category.length > MAX_CATEGORY_LENGTH) {
    return badRequest(`Category must be ${MAX_CATEGORY_LENGTH} characters or fewer.`);
  }
  if (notes.length > MAX_NOTES_LENGTH) {
    return badRequest(`Notes must be ${MAX_NOTES_LENGTH} characters or fewer.`);
  }

  try {
    const ipHash = await sha256Hex(clientIp(headers), salt);
    const ipAllowed = await db.checkRateLimit({
      endpoint: "submit-tool",
      scope: "ip",
      keyHash: ipHash,
      windowStart: startOfHour(now),
      limit: SUBMISSION_IP_LIMIT_PER_HOUR,
    });
    if (!ipAllowed) return { status: 429, body: { ...RATE_LIMITED_SUBMISSION } };

    const result = await db.insertSubmission({
      name,
      url,
      category: category || null,
      notes: notes || null,
    });
    if (result.ok) return { status: 200, body: { ...GENERIC_SUCCESS } };
    log(`submit-tool insert failed with code ${result.code ?? "unknown"}`);
    return { status: 500, body: { ...SERVER_ERROR } };
  } catch (err) {
    log(`submit-tool error: ${err instanceof Error ? err.name : "unknown"}`);
    return { status: 500, body: { ...SERVER_ERROR } };
  }
}
