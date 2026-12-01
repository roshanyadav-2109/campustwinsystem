import "server-only";
import { createClient } from "@supabase/supabase-js";

// Server-only client with the service key, for the few things a signed-in person's own session may not do: the demo
// sign-in, the sign-in page's institution name and colour, device records. Never used to read an institution's
// Operations data on someone's behalf (that always goes through the person's own session and row security).
export function serviceClient(schema: "public" | "core" = "public") {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase service key is not configured");
  return createClient(url, key, { db: { schema }, auth: { autoRefreshToken: false, persistSession: false } });
}

// Whether "Continue with Google" / "Continue with Microsoft" are on here.
export const GOOGLE_ON = () => process.env.OPS_GOOGLE_SIGNIN === "1";
export const MICROSOFT_ON = () => process.env.OPS_MICROSOFT_SIGNIN === "1";
