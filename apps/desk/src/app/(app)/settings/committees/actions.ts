"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Runs with the desk admin's own session; row security lets only desk admins write. Nobody can add themselves (database rule).
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const date = (f: FormData, k: string) => { const s = str(f, k); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; };
const done = (ok: string): ActionResult => { revalidatePath("/settings", "layout"); revalidatePath("/committees"); return { ok }; };
const NO: ActionResult = { error: "Only a desk admin can change committees." };
const KINDS = ["sgrc", "staff_grievance", "icc", "anti_ragging", "sc_st_cell", "generic"];
const ROLES = ["chair", "member", "secretary", "external", "ombudsperson"];

export async function saveCommittee(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx(); if (!ctx.isAdmin) return NO;
  const id = str(f, "id");
  const quorum = Number(str(f, "quorum"));
  const row = {
    name: str(f, "name"), kind: str(f, "kind"), quorum, term_from: date(f, "term_from"), term_to: date(f, "term_to"),
    public_listed: f.get("public_listed") === "on", show_process: f.get("show_process") === "on", confidential: f.get("confidential") === "on",
    contact_email: str(f, "contact_email") || null, contact_phone: str(f, "contact_phone") || null, address: str(f, "address") || null,
  };
  if (!row.name || !KINDS.includes(row.kind) || !(quorum >= 1 && quorum <= 25)) return { error: "Give the committee a name, a type and a quorum of 1 to 25." };
  const t = loose(ctx.db).from("committee");
  const { error } = /^\d+$/.test(id) ? await t.update(row).eq("id", Number(id)).eq("org_id", ctx.org.id) : await t.insert({ ...row, org_id: ctx.org.id });
  return error ? { error: friendly(error.message) } : done("Committee saved.");
}

export async function addCommitteeMember(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx(); if (!ctx.isAdmin) return NO;
  const user = str(f, "user");
  const role = str(f, "role");
  if (!ROLES.includes(role)) return { error: "Choose a role." };
  let name = str(f, "name");
  if (user) {
    const { data: people } = await loose(ctx.db).rpc("committee_people", { p_org: ctx.org.id });
    const p = ((people ?? []) as { user_id: string; email: string }[]).find((x) => x.user_id === user);
    if (!p) return { error: "That person has no access to this help desk. Give them a role under People and roles first." };
    name = name || p.email;
  }
  if (!name) return { error: "Give the member a name." };
  const { error } = await loose(ctx.db).from("committee_member").insert({
    org_id: ctx.org.id, committee_id: Number(str(f, "committee")), user_id: user || null, name, role,
    email: str(f, "email") || null, phone: str(f, "phone") || null, show_public: f.get("show_public") === "on",
  });
  return error ? { error: friendly(error.message) } : done("Member added.");
}

export async function removeCommitteeMember(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx(); if (!ctx.isAdmin) return NO;
  const { error } = await loose(ctx.db).from("committee_member").update({ active: false }).eq("id", Number(str(f, "id"))).eq("org_id", ctx.org.id);
  return error ? { error: friendly(error.message) } : done("Member removed from the committee. Their access to its cases ends now.");
}
