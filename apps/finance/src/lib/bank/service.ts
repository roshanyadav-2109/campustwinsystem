import "server-only";
import { createClient } from "@supabase/supabase-js";

// Service-key client for the `fin` schema. Used ONLY for what a signed-in person's session may not do: reading the customer's
// own gateway secrets (fin.gateway_svc_creds) and recording a signed webhook (fin.gateway_svc_event). Never for reading books.
export function finService() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase service key is not configured");
  return createClient(url, key, { db: { schema: "fin" }, auth: { autoRefreshToken: false, persistSession: false } });
}
