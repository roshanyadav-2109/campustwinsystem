"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { str } from "@/lib/drive";
import type { ActionResult } from "@/components/action-form";

type Prev = ActionResult;
const num = (f: FormData, k: string) => { const n = Number(f.get(k)); return Number.isInteger(n) && n > 0 ? n : null; };
const done = (ok: string): ActionResult => { revalidatePath("/office/recruiters"); return { ok }; };

// The invitation link is shown once (email delivery is off): the office copies it to the recruiter.
export async function inviteRecruiter(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("recruiter_invite_create", { p_org: org.id, p_company: num(f, "company"), p_email: str(f, "email"), p_name: str(f, "name"),
    p_role: str(f, "role") === "company_admin" ? "company_admin" : "member" });
  if (error) return { error: friendly(error.message) };
  const host = (await headers()).get("host") ?? "placement.campustwin.org";
  const link = `https://${host}/join/${(data as { token: string }).token}`;
  revalidatePath("/office/recruiters");
  return { ok: "Invitation made. Copy the link now; it is shown once.", go: `/office/recruiters?r=${Date.now()}#invite=${encodeURIComponent(link)}` };
}

export async function revokeInvite(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("recruiter_invite_revoke", { p_org: org.id, p_id: num(f, "id") });
  return error ? { error: friendly(error.message) } : done("Invitation withdrawn.");
}

export async function setRecruiterActive(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const on = f.get("on") === "1";
  const { error } = await loose(db).rpc("recruiter_set_active", { p_org: org.id, p_id: num(f, "id"), p_active: on, p_reason: str(f, "reason") || null });
  return error ? { error: friendly(error.message) } : done(on ? "Access given back." : "Access removed.");
}

export async function shareDrive(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const open = f.get("open") === "1";
  const { error } = await loose(db).rpc("drive_share_set", { p_org: org.id, p_drive: num(f, "drive"), p_open: open });
  return error ? { error: friendly(error.message) } : done(open ? "Drive opened to the company's recruiters." : "Drive closed to recruiters.");
}

export async function decideSlots(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const ids = f.getAll("slot").map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (!ids.length) return { error: "Tick at least one time." };
  const ok = f.get("approve") === "1";
  const { data, error } = await loose(db).rpc("slot_approve", { p_org: org.id, p_slots: ids, p_approve: ok });
  return error ? { error: friendly(error.message) } : done(`${data} ${ok ? "confirmed" : "turned down"}.`);
}

export async function saveRecruiterSettings(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("recruiter_setting_save", { p_org: org.id, p_fields: f.getAll("field").map(String),
    p_contact_after: str(f, "contact_after") === "never" ? "never" : "shortlisted", p_jobs: f.get("jobs") === "1", p_results: f.get("results") === "1",
    p_slots: f.get("slots") === "1", p_offers: f.get("offers") === "1" });
  return error ? { error: friendly(error.message) } : done("Saved.");
}
