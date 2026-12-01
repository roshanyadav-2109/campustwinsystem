"use server";
import { actor, done, dbError, str, isDay, intOrNull } from "@/lib/act";
import { KINDS, type UnitKind } from "@/lib/context";
import type { ActionResult } from "@/components/action-form";

// Units, unit staff and head roles. The database functions (0314) decide who may do what; never oneself.

export async function saveUnit(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id"));
  const kind = str(f, "kind") as UnitKind;
  if (!id && !KINDS.includes(kind)) return { error: "Choose what kind of unit this is." };
  const name = str(f, "name");
  if (!name || name.length > 80) return { error: "Give the unit a name of up to 80 letters." };
  const code = str(f, "code");
  if (code.length > 20) return { error: "Keep the code to 20 letters." };
  const { data, error } = await a.ldb.rpc("ops_unit_save", {
    p_id: id, p_kind: kind || "hostel", p_name: name, p_code: code || null, p_parent: intOrNull(str(f, "parent")), p_active: str(f, "active") !== "off",
  });
  if (error) return { error: dbError(error) };
  if (!id) return { ...done("Unit added."), go: `/units/${data}` };
  return done("Saved.");
}

export async function archiveUnit(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id"));
  const { data } = id ? await a.ldb.schema("ops").from("ops_unit").select("id, kind, name, code, parent_id, active").eq("id", id).maybeSingle() : { data: null };
  const u = data as { id: number; kind: string; name: string; code: string | null; parent_id: number | null; active: boolean } | null;
  if (!u) return { error: "That unit was not found." };
  const { error } = await a.ldb.rpc("ops_unit_save", { p_id: u.id, p_kind: u.kind, p_name: u.name, p_code: u.code, p_parent: u.parent_id, p_active: !u.active });
  if (error) return { error: dbError(error) };
  return done(u.active ? "Unit archived. Its history stays." : "Unit is back in use.");
}

export async function setUnitStaff(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const unit = intOrNull(str(f, "unit"));
  const staff = intOrNull(str(f, "staff"));
  const role = str(f, "role");
  const starts = str(f, "starts"), ends = str(f, "ends");
  if (!unit || !staff) return { error: "Choose a staff member." };
  if (!["head", "staff", "viewer"].includes(role)) return { error: "Choose in charge, staff or view only." };
  if ((starts && !isDay(starts)) || (ends && !isDay(ends))) return { error: "Check the dates." };
  const { error } = await a.ldb.rpc("opsg_unit_staff_set", { p_unit: unit, p_staff: staff, p_role: role, p_starts: starts || null, p_ends: ends || null });
  if (error) return { error: dbError(error) };
  return done("Saved.");
}

export async function endUnitStaff(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "That assignment was not found." };
  const { error } = await a.ldb.rpc("opsg_unit_staff_end", { p_id: id, p_remove: str(f, "remove") === "1" });
  if (error) return { error: dbError(error) };
  return done(str(f, "remove") === "1" ? "Removed." : "Taken off the unit from today.");
}

// Which messes / facilities zones draw from a store (0420). Store side only: the store's head, the stores head, an admin.
export async function linkStore(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const store = intOrNull(str(f, "store")), unit = intOrNull(str(f, "unit"));
  if (!store || !unit) return { error: "Choose a unit." };
  const on = str(f, "on") === "1";
  const { error } = await a.ldb.rpc("opsg_store_link", { p_store: store, p_unit: unit, p_on: on });
  if (error) return { error: dbError(error) };
  return done(on ? "It can now draw from this store." : "It no longer draws from this store.");
}

export async function setGrant(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const staff = intOrNull(str(f, "staff"));
  const role = str(f, "role");
  const starts = str(f, "starts"), ends = str(f, "ends");
  if (!staff || !role) return { error: "Choose a staff member and a role." };
  if ((starts && !isDay(starts)) || (ends && !isDay(ends))) return { error: "Check the dates." };
  const { error } = await a.ldb.rpc("ops_grant_set", { p_staff: staff, p_role: role, p_starts: starts || null, p_ends: ends || null });
  if (error) return { error: dbError(error) };
  return done("Head role saved.");
}

export async function endGrant(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "That role was not found." };
  const { error } = await a.ldb.rpc("ops_grant_end", { p_id: id, p_remove: str(f, "remove") === "1" });
  if (error) return { error: dbError(error) };
  return done("Head role ended.");
}

export async function addTitles(): Promise<ActionResult> {
  const a = await actor();
  const { data, error } = await a.ldb.rpc("ops_add_titles");
  if (error) return { error: dbError(error) };
  return done(Number(data) ? `${data} Operations titles added. Give them to people under Positions in CampusTwin.` : "The Operations titles are already there.");
}
