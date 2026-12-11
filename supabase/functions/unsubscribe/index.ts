import { emailAdapterFromEnv } from "../_shared/supabase-adapter.ts";
import { handleUnsubscribe } from "../_shared/email.ts";

Deno.serve({ port: Number(Deno.env.get("PORT") ?? "8000") }, async (req: Request) => {
  if (req.method !== "GET" && req.method !== "POST" && req.method !== "OPTIONS") {
    return new Response("Method not allowed.", { status: 405 });
  }
  const db = emailAdapterFromEnv({ SUPABASE_URL: Deno.env.get("SUPABASE_URL"), SUPABASE_SERVICE_ROLE_KEY: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") });
  return handleUnsubscribe(req, db, { log: (m: string) => console.error(m) });
});
