import { adapterFromEnv, turnstileVerifierFromEnv } from "../_shared/supabase-adapter.ts";
import { createPublicFormHandler, handleNewsletterSignup } from "../_shared/public-forms-server.ts";

Deno.serve({ port: Number(Deno.env.get("PORT") ?? "8000") }, createPublicFormHandler(
  handleNewsletterSignup,
  () => adapterFromEnv({ SUPABASE_URL: Deno.env.get("SUPABASE_URL"), SUPABASE_SERVICE_ROLE_KEY: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") }),
  { salt: Deno.env.get("FORM_RATE_LIMIT_SALT") ?? "", log: (message: string) => console.error(message), verifyTurnstile: turnstileVerifierFromEnv({ TURNSTILE_SECRET_KEY: Deno.env.get("TURNSTILE_SECRET_KEY") }) },
));
