// POST /newsletter-signup Edge Function
// (Phase 1, Task 05B, Point 5 corrections; CORS, body-size, and
// client-IP fixes in Task 08, Stage 6).
//
// Public endpoint: verify_jwt is false in supabase/config.toml so the
// form can call it without a signed-in user. Authentication is not
// needed because the endpoint only inserts a signup row, rate limited
// and validated server-side. The insert uses the server-side
// credential held as Edge Function secrets (SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY); see supabase/functions/README.md.
// Never log the request body: a honeypot payload must leave no trace.
// The PORT env var is honored only for local testing; the Supabase
// platform routes to the default port when it is unset.
//
// Transport (method gating, CORS for theaifact.com only, the 16 KiB
// body-size cap, content-type and JSON validation) lives in the
// shared createPublicFormHandler; this file only wires the handler
// and the adapter.

import { adapterFromEnv } from "../_shared/supabase-adapter.ts";
import {
  createPublicFormHandler,
  handleNewsletterSignup,
} from "../_shared/public-forms-server.ts";

Deno.serve({ port: Number(Deno.env.get("PORT") ?? "8000") }, createPublicFormHandler(
  handleNewsletterSignup,
  () => adapterFromEnv({
    SUPABASE_URL: Deno.env.get("SUPABASE_URL"),
    SUPABASE_SERVICE_ROLE_KEY: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  }),
  {
    salt: Deno.env.get("FORM_RATE_LIMIT_SALT") ?? "",
    log: (message: string) => console.error(message),
  },
));
