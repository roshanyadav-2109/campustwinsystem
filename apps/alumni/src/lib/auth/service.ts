import "server-only";
import { createClient } from "@supabase/supabase-js";

// Service-role client on the `core` schema: only for sign-in plumbing (second-step marks, throttle, links). Never
// handed anything a browser sent without being checked first.
export function coreService() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase service key is not configured");
  return createClient(url, key, { db: { schema: "core" }, auth: { autoRefreshToken: false, persistSession: false } });
}
export function adminAuth() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase service key is not configured");
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } }).auth.admin;
}
