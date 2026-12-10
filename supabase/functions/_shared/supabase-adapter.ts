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

import type { FormDb } from "./public-forms-server.ts";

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
