"use server";
import { revalidatePath } from "next/cache";
import { getItCtx as getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { ROLE_INFO } from "@/lib/roles";
import type { ActionResult } from "@/components/action-form";

const ROLES = ROLE_INFO.map((r) => r.code).filter((c) => c !== "owner");

// Limit a role to some campuses (0891). fin.set_role_campuses decides who may; none ticked = every campus.
export async function setRoleCampuses(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const user = String(f.get("user") ?? "");
  const role = String(f.get("role") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(user) || !ROLES.includes(role)) return { error: "Role not found." };
  const campuses = [...new Set(f.getAll("campus").map((v) => Number(v)).filter((n) => Number.isSafeInteger(n) && n > 0))];
  const { error } = await loose(ctx.db).rpc("set_role_campuses", { p_org: ctx.org.id, p_user: user, p_role: role, p_campuses: campuses });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: campuses.length ? "Campuses saved." : "This role now covers every campus." };
}
