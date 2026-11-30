"use server";
import { headers } from "next/headers";
import { serviceClient } from "@/lib/service";

export type StatusResult =
  | { state: "idle" }
  | { state: "none" }
  | { state: "limited" }
  | { state: "found"; post: string; status: string; appliedOn: string; updatedOn: string; interviews: Interview[] };
export type Interview = { when: string; minutes: number; mode: string; round: string | null; link: string | null; venue: string | null };

// Status needs the email and the reference together. Anything that does not match gives one and the
// same answer, so nobody can find out whether an address has applied.
export async function checkStatus(sub: string, _prev: StatusResult, f: FormData): Promise<StatusResult> {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(sub)) return { state: "none" };
  const email = String(f.get("email") ?? "").trim().slice(0, 220);
  const ref = String(f.get("ref") ?? "").trim().slice(0, 20);
  const h = await headers();
  const ip = h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const { data, error } = await serviceClient("hr").rpc("public_status", { p_sub: sub, p_email: email, p_ref: ref, p_ip: ip });
  if (error || !data) return { state: "none" };
  const r = data as { found: boolean; limited?: boolean; post?: string; status?: string; applied_on?: string; updated_on?: string; interviews?: Interview[] };
  if (r.limited) return { state: "limited" };
  if (!r.found) return { state: "none" };
  return { state: "found", post: r.post ?? "", status: r.status ?? "", appliedOn: r.applied_on ?? "", updatedOn: r.updated_on ?? "", interviews: Array.isArray(r.interviews) ? r.interviews : [] };
}
