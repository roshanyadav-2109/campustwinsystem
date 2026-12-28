import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { CalendarApp } from "@/components/calendar/add-to-calendar";

const GOOGLE = ["gmail.com", "googlemail.com"], LIVE = ["outlook.com", "hotmail.com", "live.com", "msn.com"];

/** Which calendar this person has (owner, 28 Dec 2026: "based on the login used"): the account they sign in with, then their
 *  email address, then the only one the institution allows. Null when none of these tells: both are offered. */
export async function calendarApp(schoolId: number): Promise<CalendarApp | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const meta = data?.claims?.app_metadata as { provider?: string; providers?: string[] } | undefined;
  const mail = String(data?.claims?.email ?? "").split("@")[1]?.toLowerCase() ?? "", microsoft: CalendarApp = LIVE.includes(mail) ? "live" : "outlook";
  const has = new Set([...(meta?.providers ?? []), meta?.provider]);
  if (has.has("google") !== has.has("azure")) return has.has("google") ? "google" : microsoft;
  if (GOOGLE.includes(mail)) return "google";
  if (LIVE.includes(mail)) return "live";
  const { data: school } = await supabase.from("school").select("sign_in_methods").eq("id", schoolId).maybeSingle();
  const ways = (school as { sign_in_methods?: string[] } | null)?.sign_in_methods ?? [];
  if (ways.includes("google") !== ways.includes("microsoft")) return ways.includes("google") ? "google" : "outlook";
  return null;
}
