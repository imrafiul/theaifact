import { createClient } from "@supabase/supabase-js";

// Publishable values only. The anon key is safe to ship in client code;
// it is gated by Row Level Security. Never put the service_role key here.
export const SUPABASE_URL = "https://grtryeptmwyxidomvzzi.supabase.co";
export const SUPABASE_ANON_KEY =
  "sb_publishable_0aXX4rPH81iLfhLl_fytwg_CXcz7Z4W";

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
