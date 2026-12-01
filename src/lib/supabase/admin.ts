import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "@/lib/supabase/config";
import type { DatabaseWithAreas as Database } from "@/lib/database.areas";
import { rawFetch } from "@/lib/supabase/raw-fetch";

// Server-only client with the service-role key: it skips row security, so it is
// used for one job only — creating the login for a registered person the first
// time they sign in with Google. Never import it from client code.
// It holds no per-person state, so one client is shared by every request in this server copy.
let admin: ReturnType<typeof createClient<Database>> | null = null;
export function createAdminClient() {
  if (admin) return admin;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  admin = createClient<Database>(SUPABASE_URL, key, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: rawFetch },
  });
  return admin;
}
