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

export const NEWSLETTER_IP_LIMIT_PER_HOUR = 5;
export const NEWSLETTER_EMAIL_LIMIT_PER_DAY = 3;
export const SUBMISSION_IP_LIMIT_PER_HOUR = 10;
// Global limits: legitimate volume is a few submissions per day and
// zero newsletter subscribers at Task 06 close, so these ceilings are
// far above real traffic while bounding distributed spam per endpoint.
export const NEWSLETTER_GLOBAL_LIMIT_PER_HOUR = 100;
export const SUBMISSION_GLOBAL_LIMIT_PER_HOUR = 60;
export const TURNSTILE_HOSTNAMES = ["theaifact.com", "www.theaifact.com"];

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
    scope: "ip" | "email" | "global";
    keyHash: string;
    windowStart: Date;
    limit: number;
  }): Promise<boolean>;
  // Atomically claims a hashed CAPTCHA token; false means replay.
  claimCaptchaToken(tokenHash: string): Promise<boolean>;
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

// First client IP from the headers the platform supplies. Only the
// hash of the result is ever stored; the raw address is never logged.
export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0].trim();
    if (first) return first;
  }
  return (
    headers.get("cf-connecting-ip") ||
    headers.get("x-real-ip") ||
    "unknown"
  );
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

export interface TurnstileResult { success: boolean; hostname?: string; action?: string; challenge_ts?: string; }
export type TurnstileVerifier = (token: string, ip: string) => Promise<TurnstileResult>;
export interface HandlerOptions {
  now?: Date;
  salt?: string;
  log?: Logger;
  verifyTurnstile?: TurnstileVerifier;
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

async function captchaGate(input: Record<string, unknown>, headers: Headers, db: FormDb, options: HandlerOptions, action: string, salt: string, now: Date): Promise<JsonResponse | null> {
  const token = typeof input.turnstile_token === "string" ? input.turnstile_token.trim() : "";
  if (!token || token.length > 4096) return badRequest("Please complete the verification check.");
  if (!options.verifyTurnstile) return { status: 503, body: { ok: false, error: "Verification is unavailable. Please try again later." } };
  let result: TurnstileResult;
  try { result = await options.verifyTurnstile(token, clientIp(headers)); }
  catch { return { status: 503, body: { ok: false, error: "Verification is unavailable. Please try again later." } }; }
  const ts = result.challenge_ts ? Date.parse(result.challenge_ts) : NaN;
  if (!result.success || !TURNSTILE_HOSTNAMES.includes(result.hostname ?? "") || result.action !== action || !Number.isFinite(ts) || now.getTime() - ts > 5 * 60 * 1000 || ts - now.getTime() > 60 * 1000) {
    return badRequest("Verification failed. Please try again.");
  }
  let claimed: boolean;
  try { claimed = await db.claimCaptchaToken(await sha256Hex(token, salt)); }
  catch { return { status: 503, body: { ok: false, error: "Verification is unavailable. Please try again later." } }; }
  if (!claimed) return badRequest("Verification failed. Please try again.");
  return null;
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

  const gate = await captchaGate(input, headers, db, options, "newsletter-signup", salt, now);
  if (gate) return gate;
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
    const globalAllowed = await db.checkRateLimit({ endpoint: "newsletter-signup", scope: "global", keyHash: "global", windowStart: startOfHour(now), limit: NEWSLETTER_GLOBAL_LIMIT_PER_HOUR });
    if (!globalAllowed) return { status: 429, body: { ...RATE_LIMITED_SUBMISSION } };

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

  const gate = await captchaGate(input, headers, db, options, "submit-tool", salt, now);
  if (gate) return gate;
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
    const globalAllowed = await db.checkRateLimit({ endpoint: "submit-tool", scope: "global", keyHash: "global", windowStart: startOfHour(now), limit: SUBMISSION_GLOBAL_LIMIT_PER_HOUR });
    if (!globalAllowed) return { status: 429, body: { ...RATE_LIMITED_SUBMISSION } };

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

// Transport protections reconciled to deployed production baseline:
// exact approved origins, OPTIONS preflight, 16 KiB streamed body cap
// before JSON parsing, content-type and method gating.
export const MAX_REQUEST_BODY_BYTES = 16384;
export const ALLOWED_ORIGINS: readonly string[] = ["https://theaifact.com", "https://www.theaifact.com"];
export const ALLOWED_CORS_HEADERS = "authorization, x-client-info, apikey, content-type";
function corsHeaders(origin: string | null): Record<string, string> {
  const h: Record<string, string> = { Vary: "Origin" };
  if (origin && ALLOWED_ORIGINS.includes(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}
export function createPublicFormHandler(
  handler: (body: unknown, headers: Headers, db: FormDb, options: HandlerOptions) => Promise<JsonResponse>,
  getDb: () => FormDb,
  options: HandlerOptions = {},
) {
  return async (req: Request): Promise<Response> => {
    const origin = req.headers.get("origin");
    const cors = corsHeaders(origin);
    const json = (status: number, body: Record<string, unknown>) =>
      new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
    if (req.method === "OPTIONS") {
      if (!origin || !ALLOWED_ORIGINS.includes(origin)) return json(403, { ok: false, error: "Origin not allowed." });
      return new Response(null, { status: 200, headers: { ...cors, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": ALLOWED_CORS_HEADERS, "Access-Control-Max-Age": "86400" } });
    }
    if (req.method !== "POST") return json(405, { ok: false, error: "Method not allowed." });
    const media = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (media !== "application/json") return json(415, { ok: false, error: "Unsupported content type." });
    const len = Number(req.headers.get("content-length"));
    if (Number.isFinite(len) && len > MAX_REQUEST_BODY_BYTES) return json(413, { ok: false, error: "Request body too large." });
    if (!req.body) return json(400, { ok: false, error: "Request body is required." });
    const reader = req.body.getReader(); const chunks: Uint8Array[] = []; let total = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; total += value.byteLength;
      if (total > MAX_REQUEST_BODY_BYTES) { await reader.cancel(); return json(413, { ok: false, error: "Request body too large." }); }
      chunks.push(value); }
    let text: string;
    try { const all = new Uint8Array(total); let off = 0; for (const c of chunks) { all.set(c, off); off += c.byteLength; } text = new TextDecoder("utf-8", { fatal: true }).decode(all); }
    catch { return json(400, { ok: false, error: "Request body is not valid UTF-8." }); }
    let body: unknown;
    try { body = JSON.parse(text); } catch { return json(400, { ok: false, error: "Request body is not valid JSON." }); }
    let db: FormDb;
    try { db = getDb(); } catch { return json(500, { ...SERVER_ERROR }); }
    const result = await handler(body, req.headers, db, options);
    return json(result.status, result.body);
  };
}

// Production database adapter for the public-form Edge Functions
// (Phase 1, Task 05B, Point 5 corrections).
//
// Talks to PostgREST over fetch with the server-side credential held
// as Edge Function secrets (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY).
// No Supabase JS client dependency, so the function has no npm install
// step and the handler logic stays testable with a fake adapter.
//
// The service_role key bypasses Row Level Security. That is the
// point: after migration 05 the public INSERT policies on
// newsletter_subscribers and submissions are gone, so only this
// server-side path can insert. The credential never appears in
// frontend code, in this repository, or in any document. It is set
// in the Supabase dashboard as an Edge Function secret.
//
// Rate limiting goes through the check_form_rate_limit RPC created
// by migration 05. The RPC is SECURITY DEFINER and increments the
// counter atomically (INSERT ... ON CONFLICT DO UPDATE), so two
// concurrent requests cannot both slip under the limit.


export interface SupabaseAdapterConfig {
  url: string;
  serviceRoleKey: string;
  fetchImpl?: typeof fetch;
}

function postgrestErrorCode(body: unknown): string | undefined {
  if (body && typeof body === "object" && "code" in body) {
    const code = (body as Record<string, unknown>).code;
    if (typeof code === "string") return code;
  }
  return undefined;
}

export function createSupabaseAdapter(config: SupabaseAdapterConfig): FormDb {
  const base = config.url.replace(/\/$/, "");
  const fetchImpl = config.fetchImpl ?? fetch;
  const headers = {
    apikey: config.serviceRoleKey,
    Authorization: `Bearer ${config.serviceRoleKey}`,
    "Content-Type": "application/json",
    Prefer: "return=minimal",
  };

  async function insert(
    table: string,
    row: Record<string, unknown>,
  ): Promise<{ ok: true } | { ok: false; code?: string }> {
    const res = await fetchImpl(`${base}/rest/v1/${table}`, {
      method: "POST",
      headers,
      body: JSON.stringify(row),
    });
    if (res.ok) return { ok: true };
    let code: string | undefined;
    try {
      code = postgrestErrorCode(await res.json());
    } catch {
      code = undefined;
    }
    return { ok: false, code };
  }

  return {
    insertNewsletter(row) {
      return insert("newsletter_subscribers", row);
    },
    insertSubmission(row) {
      return insert("submissions", row);
    },
    async checkRateLimit(args) {
      const res = await fetchImpl(`${base}/rest/v1/rpc/check_form_rate_limit`, {
        method: "POST",
        headers: {
          apikey: config.serviceRoleKey,
          Authorization: `Bearer ${config.serviceRoleKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          p_endpoint: args.endpoint,
          p_scope: args.scope,
          p_key_hash: args.keyHash,
          p_window_start: args.windowStart.toISOString(),
          p_limit: args.limit,
        }),
      });
      if (!res.ok) throw new Error(`rate limit RPC failed: ${res.status}`);
      const allowed = await res.json();
      return allowed === true;
    },
    async claimCaptchaToken(tokenHash) {
      const res = await fetchImpl(`${base}/rest/v1/rpc/claim_captcha_token`, {
        method: "POST", headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify({ p_token_hash: tokenHash }),
      });
      if (!res.ok) throw new Error(`captcha claim RPC failed: ${res.status}`);
      return (await res.json()) === true;
    },
  };
}

// Build the adapter from the Edge Function environment. Throws when
// a secret is missing, so a misconfigured deploy fails loudly at
// request time instead of inserting with the wrong credential.
export function adapterFromEnv(env: Record<string, string | undefined>): FormDb {
  const url = env.SUPABASE_URL;
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY secrets are not set.");
  }
  return createSupabaseAdapter({ url, serviceRoleKey });
}

// Server-side Turnstile verification. Secret stays in Edge Function
// secrets only. Any network or parse failure throws, and handlers
// fail closed with 503.
export function turnstileVerifierFromEnv(env: Record<string, string | undefined>, fetchImpl: typeof fetch = fetch) {
  const secret = env.TURNSTILE_SECRET_KEY;
  if (!secret) return undefined;
  return async (token: string, ip: string) => {
    const form = new URLSearchParams({ secret, response: token, remoteip: ip });
    const res = await fetchImpl("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form, signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`siteverify failed: ${res.status}`);
    return await res.json();
  };
}


Deno.serve({ port: Number(Deno.env.get("PORT") ?? "8000") }, createPublicFormHandler(
  handleNewsletterSignup,
  () => adapterFromEnv({ SUPABASE_URL: Deno.env.get("SUPABASE_URL"), SUPABASE_SERVICE_ROLE_KEY: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") }),
  { salt: Deno.env.get("FORM_RATE_LIMIT_SALT") ?? "", log: (message: string) => console.error(message), verifyTurnstile: turnstileVerifierFromEnv({ TURNSTILE_SECRET_KEY: Deno.env.get("TURNSTILE_SECRET_KEY") }) },
));
