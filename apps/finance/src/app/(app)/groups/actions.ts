"use server";
import { getCtx } from "@/lib/context";
import { str, idOf, done, rpc } from "@/lib/f";
import type { ActionResult } from "@/components/action-form";

// Package F: trust groups. Adding an entity needs finance-head rights in the group's owner AND in the entity (checked in the database).
const uuid = (s: string) => (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s) ? s : null);

export async function createGroup(_: ActionResult, f: FormData): Promise<ActionResult> {
  const name = str(f, "name");
  if (!name) return { error: "Give the group a name." };
  return rpc("group_create", { p_org: (await getCtx()).org.id, p_name: name }, "Group created.", "/groups");
}

export async function addMember(_: ActionResult, f: FormData): Promise<ActionResult> {
  const g = idOf(str(f, "group_id")), m = uuid(str(f, "member"));
  if (!g || !m) return { error: "Choose the organisation to add." };
  return rpc("group_add_member", { p_group: g, p_member: m, p_label: str(f, "label") || null }, "Institution added to the group.", `/groups/${g}`);
}

export async function removeMember(_: ActionResult, f: FormData): Promise<ActionResult> {
  const g = idOf(str(f, "group_id")), m = uuid(str(f, "member"));
  if (!g || !m) return { error: "Unknown institution." };
  return rpc("group_remove_member", { p_group: g, p_member: m }, "Institution removed from the group.", `/groups/${g}`);
}

export async function grantGroup(_: ActionResult, f: FormData): Promise<ActionResult> {
  const g = idOf(str(f, "group_id"));
  if (!g || !str(f, "email")) return { error: "Enter the person's email." };
  return rpc("group_grant", { p_group: g, p_email: str(f, "email"), p_role: str(f, "role") === "head" ? "head" : "viewer" }, "Group access given.", `/groups/${g}?view=people`);
}

export async function revokeGroup(_: ActionResult, f: FormData): Promise<ActionResult> {
  const g = idOf(str(f, "group_id")), u = uuid(str(f, "user_id"));
  if (!g || !u) return { error: "Unknown person." };
  return rpc("group_revoke", { p_group: g, p_user: u }, "Group access removed.", `/groups/${g}?view=people`);
}

export async function tagAccount(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = idOf(str(f, "account_id")), g = idOf(str(f, "group_id"));
  if (!a) return { error: "Choose the account." };
  return rpc("ic_tag", { p_account: a, p_counterparty: uuid(str(f, "counterparty")), p_note: str(f, "note") || null }, "Intercompany tag saved.", `/groups/${g}?view=ic`);
}

export async function pushChart(_: ActionResult, f: FormData): Promise<ActionResult> {
  const g = idOf(str(f, "group_id")), s = uuid(str(f, "source"));
  if (!g || !s) return { error: "Choose the institution whose chart to copy." };
  return rpc("group_push_chart", { p_group: g, p_source: s }, (d) => `Chart copied (version ${d?.version}): ${d?.added} accounts added${d?.skipped?.length ? `, ${d.skipped.length} entities skipped (you are not their finance head)` : ""}.`, `/groups/${g}?view=people`);
}
