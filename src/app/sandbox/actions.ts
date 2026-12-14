"use server";
// One-click demo sign-in, DEMO environment only (src/lib/sandbox.ts says why it cannot work on live). No password, no email,
// no second step and no device name (src/lib/sandbox-signin.ts).
import { createAdminClient } from "@/lib/supabase/admin";
import { sandboxReady, demoLogins } from "@/lib/sandbox";
import { sandboxSignIn } from "@/lib/sandbox-signin";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
const SUFFIX = process.env.NEXT_PUBLIC_HOST_SUFFIX || "";
const LABEL = /^[a-z0-9][a-z0-9-]{0,62}$/;

export type DemoResult = { go: string } | { error: string };

/** Signs in as `email` (one of the listed logins, or any login of the demo database) and says where to go. */
export async function demoSignIn(emailIn: string, hostIn: string, pathIn: string): Promise<DemoResult> {
  if (!(await sandboxReady())) return { error: "Demo sign-in works only in the demo environment." };
  const email = String(emailIn ?? "").trim().toLowerCase().slice(0, 200);
  if (!/^[^@\s]+@[^@\s]+$/.test(email)) return { error: "Enter a login's email." };
  const host = LABEL.test(String(hostIn ?? "")) ? String(hostIn) : null;
  const path = typeof pathIn === "string" && pathIn.startsWith("/") && !pathIn.startsWith("//") ? pathIn.slice(0, 300) : "/dashboard";

  const signed = await sandboxSignIn(email, host);
  if ("error" in signed) return signed;
  const admin = createAdminClient();

  // The listed button says where it lands; a typed email lands on the institution's portal (or the console for our team).
  let where = host;
  if (!where) {
    const known = (await demoLogins()).find((l) => l.email.toLowerCase() === email && l.email);
    where = known?.host ?? null;
  }
  if (!where) {
    const { data: p } = await admin.from("profile").select("school_id").eq("id", signed.userId).maybeSingle();
    const sid = (p as { school_id?: number } | null)?.school_id;
    const { data: s } = sid ? await admin.from("school").select("slug").eq("id", sid).maybeSingle() : { data: null };
    where = (s as { slug?: string } | null)?.slug ?? "console";
  }
  return { go: `https://${where}${SUFFIX}.${BASE}${host ? path : where === "console" ? "/console" : "/dashboard"}` };
}
