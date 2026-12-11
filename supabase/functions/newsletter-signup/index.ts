import { adapterFromEnv, emailAdapterFromEnv, turnstileVerifierFromEnv } from "../_shared/supabase-adapter.ts";
import { createPublicFormHandler, handleNewsletterSignup } from "../_shared/public-forms-server.ts";
import { brevoMailer, startDoubleOptIn } from "../_shared/email.ts";

const env = () => ({ SUPABASE_URL: Deno.env.get("SUPABASE_URL"), SUPABASE_SERVICE_ROLE_KEY: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") });

Deno.serve({ port: Number(Deno.env.get("PORT") ?? "8000") }, createPublicFormHandler(
  handleNewsletterSignup,
  () => adapterFromEnv(env()),
  {
    salt: Deno.env.get("FORM_RATE_LIMIT_SALT") ?? "",
    log: (message: string) => console.error(message),
    verifyTurnstile: turnstileVerifierFromEnv({ TURNSTILE_SECRET_KEY: Deno.env.get("TURNSTILE_SECRET_KEY") }),
    // Stage 02: confirmation email only when BREVO_API_KEY secret is
    // set. Without it the pending subscriber is still stored.
    onNewsletterSignup: (email: string, source: string | null) => {
      const apiKey = Deno.env.get("BREVO_API_KEY");
      return startDoubleOptIn(email, source, emailAdapterFromEnv(env()), apiKey ? brevoMailer(apiKey) : null, {
        log: (message: string) => console.error(message),
      });
    },
  },
));
