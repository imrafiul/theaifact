// Phase 3 Stage 02: double opt-in email logic (Brevo Free).
// Pure logic with injected db and mailer, so tests need no network,
// no database and no credential. No secret is read here; entry files
// pass BREVO_API_KEY from Edge Function secrets only when present.
//
// Safety rules:
// - Tokens are random 32 bytes, only SHA-256 hashes are stored.
// - Daily cap 250 sends (below the Brevo Free 300 per day account
//   limit, leaving headroom). Cap counts queued plus sent rows in
//   email_sends for the current UTC day.
// - Every send first inserts an email_sends row with a unique
//   idempotency key; a duplicate key means the send already happened
//   or is in flight, so it is skipped.
// - Suppression is checked before every send.
// - Email failure never breaks signup: callers catch and log only.

export const EMAIL_DAILY_CAP = 250;
export const EMAIL_SENDER = { name: "The AI Fact", email: "newsletter@theaifact.com" } as const;
export const CONFIRMATION_TTL_MS = 48 * 60 * 60 * 1000;
export const FUNCTIONS_BASE = "https://grtryeptmwyxidomvzzi.supabase.co/functions/v1";
// Email links point at static site pages, not the Edge Functions:
// the Supabase gateway serves function HTML as text/plain, so users
// saw raw HTML. The site pages call the functions with fetch.
export const SITE_BASE = "https://www.theaifact.com";

export type SubscriberStatus = "pending" | "confirmed" | "unsubscribed";
export interface Subscriber {
  email: string;
  status: SubscriberStatus;
  confirmation_expires_at: string | null;
}
export interface EmailDb {
  getSubscriberByEmail(email: string): Promise<Subscriber | null>;
  getSubscriberByConfirmationHash(hash: string): Promise<Subscriber | null>;
  getSubscriberByUnsubscribeHash(hash: string): Promise<Subscriber | null>;
  updateSubscriber(email: string, patch: Record<string, unknown>): Promise<void>;
  isSuppressed(email: string): Promise<boolean>;
  addSuppression(email: string, reason: string): Promise<void>;
  countSendsToday(dayStartIso: string): Promise<number>;
  // Returns false when the idempotency key already exists.
  claimSend(row: { idempotency_key: string; recipient_hash: string; kind: string }): Promise<boolean>;
  finishSend(idempotencyKey: string, patch: Record<string, unknown>): Promise<void>;
}
export interface Mailer {
  send(msg: { to: string; subject: string; html: string; text: string; idempotencyKey: string; unsubscribeUrl?: string; unsubscribeHeaderUrl?: string }): Promise<{ messageId?: string }>;
}
export interface EmailOptions {
  now?: Date;
  log?: (message: string) => void;
  functionsBase?: string;
  siteBase?: string;
  dailyCap?: number;
}

export async function sha256HexEmail(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export function newToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function dayStart(now: Date): string {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

// Brevo transactional API mailer. apiKey comes from secrets; when the
// secret is absent the entry file passes no mailer at all and signup
// still stores the pending subscriber without sending.
export function brevoMailer(apiKey: string, fetchImpl: typeof fetch = fetch): Mailer {
  return {
    async send(msg) {
      const headers: Record<string, string> = {
        "api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      };
      const body: Record<string, unknown> = {
        sender: { name: EMAIL_SENDER.name, email: EMAIL_SENDER.email },
        to: [{ email: msg.to }],
        subject: msg.subject,
        htmlContent: msg.html,
        textContent: msg.text,
        tags: ["theaifact", msg.idempotencyKey.split(":")[0]],
      };
      const headerUrl = msg.unsubscribeHeaderUrl ?? msg.unsubscribeUrl;
      if (headerUrl) {
        body.headers = {
          "List-Unsubscribe": `<${headerUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        };
      }
      let lastError: unknown = null;
      // Bounded retries: 3 attempts, only on network error or 5xx.
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await fetchImpl("https://api.brevo.com/v3/smtp/email", {
            method: "POST",
            headers,
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(10000),
          });
          if (res.ok) {
            const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
            return { messageId: typeof data.messageId === "string" ? data.messageId : undefined };
          }
          if (res.status < 500) throw new Error(`brevo rejected: ${res.status}`);
          lastError = new Error(`brevo failed: ${res.status}`);
        } catch (err) {
          if (err instanceof Error && err.message.startsWith("brevo rejected")) throw err;
          lastError = err;
        }
      }
      throw lastError instanceof Error ? lastError : new Error("brevo send failed");
    },
  };
}

async function sendCapped(
  db: EmailDb,
  mailer: Mailer,
  args: { to: string; kind: string; idempotencyKey: string; subject: string; html: string; text: string; unsubscribeUrl?: string; unsubscribeHeaderUrl?: string },
  options: EmailOptions,
): Promise<"sent" | "skipped-suppressed" | "skipped-cap" | "skipped-duplicate" | "failed"> {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => {});
  if (await db.isSuppressed(args.to)) return "skipped-suppressed";
  const used = await db.countSendsToday(dayStart(now));
  if (used >= (options.dailyCap ?? EMAIL_DAILY_CAP)) {
    log(`email cap reached for ${args.kind}; send deferred`);
    return "skipped-cap";
  }
  const claimed = await db.claimSend({
    idempotency_key: args.idempotencyKey,
    recipient_hash: await sha256HexEmail(args.to),
    kind: args.kind,
  });
  if (!claimed) return "skipped-duplicate";
  try {
    const result = await mailer.send({ to: args.to, subject: args.subject, html: args.html, text: args.text, idempotencyKey: args.idempotencyKey, unsubscribeUrl: args.unsubscribeUrl, unsubscribeHeaderUrl: args.unsubscribeHeaderUrl });
    await db.finishSend(args.idempotencyKey, { status: "sent", provider_message_id: result.messageId ?? null, sent_at: now.toISOString() });
    return "sent";
  } catch (err) {
    await db.finishSend(args.idempotencyKey, { status: "failed", error_code: err instanceof Error ? err.name : "unknown" }).catch(() => {});
    log(`email send failed for ${args.kind}: ${err instanceof Error ? err.name : "unknown"}`);
    return "failed";
  }
}

// Called after a newsletter signup row exists (new or duplicate).
// Confirmed, unsubscribed or suppressed addresses get no email, so a
// duplicate signup cannot be used to spam or to probe status.
export async function startDoubleOptIn(
  email: string,
  source: string | null,
  db: EmailDb,
  mailer: Mailer | null,
  options: EmailOptions = {},
): Promise<string> {
  const now = options.now ?? new Date();
  const sub = await db.getSubscriberByEmail(email);
  if (!sub) return "no-subscriber";
  if (sub.status !== "pending") return `skipped-${sub.status}`;
  if (await db.isSuppressed(email)) return "skipped-suppressed";
  const token = newToken();
  await db.updateSubscriber(email, {
    consent_source: source,
    consent_requested_at: now.toISOString(),
    confirmation_token_hash: await sha256HexEmail(token),
    confirmation_expires_at: new Date(now.getTime() + CONFIRMATION_TTL_MS).toISOString(),
  });
  if (!mailer) return "pending-no-mailer";
  const base = options.siteBase ?? SITE_BASE;
  const confirmUrl = `${base}/confirm/?token=${token}`;
  const tokenHash = await sha256HexEmail(token);
  return sendCapped(db, mailer, {
    to: email,
    kind: "confirmation",
    idempotencyKey: `confirmation:${tokenHash}`,
    subject: "Confirm your subscription to The AI Fact",
    text: `Please confirm your subscription to The AI Fact weekly digest:\n\n${confirmUrl}\n\nThis link expires in 48 hours. If you did not sign up, ignore this email and you will not be subscribed.`,
    html: `<p>Please confirm your subscription to <strong>The AI Fact</strong> weekly digest.</p><p><a href="${confirmUrl}">Confirm my subscription</a></p><p>This link expires in 48 hours. If you did not sign up, ignore this email and you will not be subscribed.</p>`,
  }, options);
}

const CORS_ORIGINS = ["https://www.theaifact.com", "https://theaifact.com"];
function emailCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  if (!CORS_ORIGINS.includes(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept",
    Vary: "Origin",
  };
}
// JSON when the site page asks for it, HTML fallback for direct
// visits and mail-client one-click posts.
function respond(req: Request, code: string, title: string, message: string): Response {
  const ok = code === "confirmed" || code === "already-confirmed" || code === "unsubscribed";
  const headers = { "Cache-Control": "no-store", ...emailCorsHeaders(req) };
  if ((req.headers.get("accept") ?? "").includes("application/json")) {
    return new Response(JSON.stringify({ ok, code, title, message }), {
      status: 200,
      headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
    });
  }
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} | The AI Fact</title></head><body style="font-family:system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 20px;line-height:1.6"><h1 style="font-size:24px">${title}</h1><p>${message}</p><p><a href="https://www.theaifact.com/">Back to The AI Fact</a></p></body></html>`;
  return new Response(html, { status: 200, headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
}
function preflight(req: Request): Response | null {
  if (req.method !== "OPTIONS") return null;
  return new Response(null, { status: 204, headers: emailCorsHeaders(req) });
}
async function tokenFrom(req: Request): Promise<string> {
  try {
    const fromQuery = new URL(req.url).searchParams.get("token");
    if (fromQuery) return fromQuery;
  } catch { /* fall through to body */ }
  if (req.method === "POST") {
    try {
      const body = await req.clone().json() as Record<string, unknown>;
      if (typeof body.token === "string") return body.token;
    } catch { /* not JSON; one-click posts carry the token in the query */ }
  }
  return "";
}
function validTokenShape(token: string): boolean {
  return /^[0-9a-f]{64}$/.test(token);
}

export async function handleConfirm(req: Request, db: EmailDb, mailer: Mailer | null, options: EmailOptions = {}): Promise<Response> {
  const pre = preflight(req);
  if (pre) return pre;
  const now = options.now ?? new Date();
  const token = await tokenFrom(req);
  if (!validTokenShape(token)) return respond(req, "invalid", "Link not valid", "This confirmation link is not valid. Please sign up again on the website.");
  const sub = await db.getSubscriberByConfirmationHash(await sha256HexEmail(token));
  if (!sub) return respond(req, "invalid", "Link not valid", "This confirmation link is not valid or has already been used. If you already confirmed, you are subscribed.");
  if (sub.status === "confirmed") return respond(req, "already-confirmed", "Already confirmed", "You are already subscribed to The AI Fact weekly digest.");
  if (sub.status === "unsubscribed") return respond(req, "unsubscribed-address", "Unsubscribed", "This address is unsubscribed. Sign up again on the website if you want to rejoin.");
  if (sub.confirmation_expires_at && Date.parse(sub.confirmation_expires_at) < now.getTime()) {
    return respond(req, "expired", "Link expired", "This confirmation link has expired. Please sign up again on the website to get a fresh link.");
  }
  const unsubToken = newToken();
  await db.updateSubscriber(sub.email, {
    status: "confirmed",
    consent_confirmed_at: now.toISOString(),
    confirmation_token_hash: null,
    confirmation_expires_at: null,
    unsubscribe_token_hash: await sha256HexEmail(unsubToken),
  });
  if (mailer) {
    const base = options.siteBase ?? SITE_BASE;
    const unsubscribeUrl = `${base}/unsubscribe/?token=${unsubToken}`;
    const recipientHash = await sha256HexEmail(sub.email);
    await sendCapped(db, mailer, {
      to: sub.email,
      kind: "welcome",
      idempotencyKey: `welcome:${recipientHash}`,
      subject: "Welcome to The AI Fact",
      text: `Welcome to The AI Fact. Once a week we send verified AI tool facts: free limits, pricing changes and commercial-use traps, checked against official sources.\n\nUnsubscribe at any time: ${unsubscribeUrl}`,
      html: `<p>Welcome to <strong>The AI Fact</strong>.</p><p>Once a week we send verified AI tool facts: free limits, pricing changes and commercial-use traps, checked against official sources.</p><p style="font-size:13px;color:#555">No longer want these emails? <a href="${unsubscribeUrl}">Unsubscribe</a>.</p>`,
      unsubscribeUrl,
      // One-click POST must hit the function; a static page cannot process it.
      unsubscribeHeaderUrl: `${options.functionsBase ?? FUNCTIONS_BASE}/unsubscribe?token=${unsubToken}`,
    }, options).catch(() => "failed");
  }
  return respond(req, "confirmed", "Subscription confirmed", "Thank you. You are now subscribed to The AI Fact weekly digest.");
}

export async function handleUnsubscribe(req: Request, db: EmailDb, options: EmailOptions = {}): Promise<Response> {
  const pre = preflight(req);
  if (pre) return pre;
  const now = options.now ?? new Date();
  const token = await tokenFrom(req);
  if (!validTokenShape(token)) return respond(req, "invalid", "Link not valid", "This unsubscribe link is not valid.");
  const sub = await db.getSubscriberByUnsubscribeHash(await sha256HexEmail(token));
  if (!sub) return respond(req, "invalid", "Link not valid", "This unsubscribe link is not valid or has already been used.");
  await db.updateSubscriber(sub.email, {
    status: "unsubscribed",
    unsubscribed_at: now.toISOString(),
    unsubscribe_token_hash: null,
    confirmation_token_hash: null,
    confirmation_expires_at: null,
  });
  await db.addSuppression(sub.email, "unsubscribe");
  return respond(req, "unsubscribed", "Unsubscribed", "You have been unsubscribed and will not receive further emails from The AI Fact.");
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

// Stage 02 email adapter: subscriber lookup/update, suppression and
// the email_sends log, over PostgREST with the same server-side
// credential. Requires the Stage 02 migration grants (service_role
// SELECT/INSERT/UPDATE on the three email tables). Type-only import
// is erased at bundle time.

export function createEmailAdapter(config: SupabaseAdapterConfig): EmailDb {
  const base = config.url.replace(/\/$/, "");
  const fetchImpl = config.fetchImpl ?? fetch;
  const headers = {
    apikey: config.serviceRoleKey,
    Authorization: `Bearer ${config.serviceRoleKey}`,
    "Content-Type": "application/json",
  };
  async function getOne(path: string): Promise<Record<string, unknown> | null> {
    const res = await fetchImpl(`${base}/rest/v1/${path}`, { headers });
    if (!res.ok) throw new Error(`email adapter GET failed: ${res.status}`);
    const rows = (await res.json()) as Array<Record<string, unknown>>;
    return rows[0] ?? null;
  }
  function toSubscriber(row: Record<string, unknown> | null): Subscriber | null {
    if (!row) return null;
    return {
      email: String(row.email),
      status: row.status as Subscriber["status"],
      confirmation_expires_at: (row.confirmation_expires_at as string | null) ?? null,
    };
  }
  const select = "select=email,status,confirmation_expires_at";
  return {
    async getSubscriberByEmail(email) {
      return toSubscriber(await getOne(`newsletter_subscribers?${select}&email=eq.${encodeURIComponent(email)}&limit=1`));
    },
    async getSubscriberByConfirmationHash(hash) {
      return toSubscriber(await getOne(`newsletter_subscribers?${select}&confirmation_token_hash=eq.${hash}&limit=1`));
    },
    async getSubscriberByUnsubscribeHash(hash) {
      return toSubscriber(await getOne(`newsletter_subscribers?${select}&unsubscribe_token_hash=eq.${hash}&limit=1`));
    },
    async updateSubscriber(email, patch) {
      const res = await fetchImpl(`${base}/rest/v1/newsletter_subscribers?email=eq.${encodeURIComponent(email)}`, {
        method: "PATCH",
        headers: { ...headers, Prefer: "return=minimal" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error(`email adapter PATCH failed: ${res.status}`);
    },
    async isSuppressed(email) {
      return (await getOne(`email_suppressions?select=email&email=eq.${encodeURIComponent(email)}&limit=1`)) !== null;
    },
    async addSuppression(email, reason) {
      const res = await fetchImpl(`${base}/rest/v1/email_suppressions?on_conflict=email`, {
        method: "POST",
        headers: { ...headers, Prefer: "resolution=ignore-duplicates,return=minimal" },
        body: JSON.stringify({ email, reason }),
      });
      if (!res.ok) throw new Error(`email adapter suppression failed: ${res.status}`);
    },
    async countSendsToday(dayStartIso) {
      const res = await fetchImpl(
        `${base}/rest/v1/email_sends?select=id&created_at=gte.${encodeURIComponent(dayStartIso)}&status=in.(queued,sent)`,
        { method: "HEAD", headers: { ...headers, Prefer: "count=exact" } },
      );
      if (!res.ok) throw new Error(`email adapter count failed: ${res.status}`);
      const range = res.headers.get("content-range") ?? "";
      const total = Number(range.split("/")[1]);
      return Number.isFinite(total) ? total : 0;
    },
    async claimSend(row) {
      const res = await fetchImpl(`${base}/rest/v1/email_sends`, {
        method: "POST",
        headers: { ...headers, Prefer: "return=minimal" },
        body: JSON.stringify({ ...row, status: "queued" }),
      });
      if (res.ok) return true;
      if (res.status === 409) return false;
      throw new Error(`email adapter claim failed: ${res.status}`);
    },
    async finishSend(idempotencyKey, patch) {
      const res = await fetchImpl(`${base}/rest/v1/email_sends?idempotency_key=eq.${encodeURIComponent(idempotencyKey)}`, {
        method: "PATCH",
        headers: { ...headers, Prefer: "return=minimal" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error(`email adapter finish failed: ${res.status}`);
    },
  };
}

export function emailAdapterFromEnv(env: Record<string, string | undefined>): EmailDb {
  const url = env.SUPABASE_URL;
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY secrets are not set.");
  }
  return createEmailAdapter({ url, serviceRoleKey });
}

Deno.serve({ port: Number(Deno.env.get("PORT") ?? "8000") }, async (req: Request) => {
  if (req.method !== "GET" && req.method !== "POST" && req.method !== "OPTIONS") {
    return new Response("Method not allowed.", { status: 405 });
  }
  const apiKey = Deno.env.get("BREVO_API_KEY");
  const mailer = apiKey ? brevoMailer(apiKey) : null;
  const db = emailAdapterFromEnv({ SUPABASE_URL: Deno.env.get("SUPABASE_URL"), SUPABASE_SERVICE_ROLE_KEY: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") });
  return handleConfirm(req, db, mailer, { log: (m: string) => console.error(m) });
});
