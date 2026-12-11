import { emailAdapterFromEnv } from "../_shared/supabase-adapter.ts";
import { brevoMailer, handleConfirm } from "../_shared/email.ts";

Deno.serve({ port: Number(Deno.env.get("PORT") ?? "8000") }, async (req: Request) => {
  if (req.method !== "GET" && req.method !== "POST" && req.method !== "OPTIONS") {
    return new Response("Method not allowed.", { status: 405 });
  }
  const apiKey = Deno.env.get("BREVO_API_KEY");
  const mailer = apiKey ? brevoMailer(apiKey) : null;
  const db = emailAdapterFromEnv({ SUPABASE_URL: Deno.env.get("SUPABASE_URL"), SUPABASE_SERVICE_ROLE_KEY: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") });
  return handleConfirm(req, db, mailer, { log: (m: string) => console.error(m) });
});
