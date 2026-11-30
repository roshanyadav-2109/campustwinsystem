import "server-only";
import { createClient } from "@supabase/supabase-js";

// Server-only client with the service key, for the few things a signed-in
// person's own session may not do: starting a sign-up, creating a login for a
// person an owner adds, public branding for the sign-in page, payment webhooks.
// Never used to read an organisation's HR data on someone's behalf.
export function serviceClient(schema: "hr" | "core") {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase service key is not configured");
  return createClient(url, key, { db: { schema }, auth: { autoRefreshToken: false, persistSession: false } });
}

// Whether "Continue with Google" is on here (the same switch the sign-in page uses).
export const GOOGLE_ON = () => process.env.HR_GOOGLE_SIGNIN === "1";
