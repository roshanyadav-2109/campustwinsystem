"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Student and parent grievances (0905). The database takes the person from the session, checks the type, the campus's linked
// Eternity Desk and who may file; for a grievance filed without a name it drops every trace of the login before the case is made
// and returns only the private tracking link, which is shown once and never stored in CampusTwin.
export type GrievanceResult = { ok?: string; error?: string; go?: string; ref?: string; link?: string } | null;

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
const TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The private page in Eternity Desk where a case is followed and files are added. */
export async function trackLink(token: string): Promise<string | null> {
  return TOKEN.test(token) ? `https://desk${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE}/t/${token}` : null;
}

function answersFrom(f: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of f.entries()) {
    if (typeof v !== "string") continue;
    if (k.startsWith("f:") && v.trim() !== "") out[k.slice(2)] = v.trim();
    if (k.startsWith("n:") && v.trim() !== "" && Number.isFinite(Number(v))) out[k.slice(2)] = Number(v);
    if (k.startsWith("m:")) out[k.slice(2)] = [...((out[k.slice(2)] as string[]) ?? []), v];
  }
  return out;
}

export async function fileGrievance(_: GrievanceResult, f: FormData): Promise<GrievanceResult> {
  const supabase = await createClient();
  const anonymous = f.get("anonymous") === "on";
  const child = Number(f.get("student_id")) || null;
  const { data, error } = await supabase.rpc("grievance_new" as never, {
    p_idem: String(f.get("idem") ?? ""),
    p_in: {
      type_id: Number(f.get("type_id")), subject: String(f.get("subject") ?? ""), description: String(f.get("description") ?? ""),
      answers: answersFrom(f), anonymous, student_id: anonymous ? null : child,
    },
  } as never);
  if (error) return { error: error.message && error.message.length < 200 ? error.message : "Something went wrong. Please try again." };
  const d = (data ?? {}) as { ref?: string; token?: string | null; anonymous?: boolean };
  revalidatePath("/dashboard/grievances");
  if (d.anonymous) {
    const link = d.token ? await trackLink(d.token) : null;
    return { ok: "Sent without your name", ref: d.ref, link: link ?? undefined };
  }
  return d.ref ? { ok: `Grievance ${d.ref} sent`, go: `/dashboard/grievances/${encodeURIComponent(d.ref)}` } : { ok: "Grievance sent" };
}

export async function replyGrievance(_: GrievanceResult, f: FormData): Promise<GrievanceResult> {
  const supabase = await createClient();
  const ref = String(f.get("ref") ?? "").slice(0, 40);
  const { data, error } = await supabase.rpc("grievance_reply" as never, { p_ref: ref, p_body: String(f.get("body") ?? "") } as never);
  if (error) return { error: "Something went wrong. Please try again." };
  if (data) return { error: String(data) };
  revalidatePath(`/dashboard/grievances/${encodeURIComponent(ref)}`);
  return { ok: "Sent" };
}
