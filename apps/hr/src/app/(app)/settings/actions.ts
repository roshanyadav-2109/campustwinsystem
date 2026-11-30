"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { serviceClient } from "@/lib/service";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Phase 0 actions: branding, locations, the calendar, set-up, roles, plan.
// Every action runs with the signed-in person's own database session, so row
// security and the database functions decide what is allowed; the checks here
// only give clearer messages. An action returns { go } instead of redirecting.

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const done = (ok: string): ActionResult => {
  revalidatePath("/", "layout");
  return { ok };
};
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const ROLES = ["hr_head", "hr_exec", "payroll", "accounts"];

// ------------------------------------------------------------ branding
export async function saveBranding(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isOwner && !ctx.isHrHead) return { error: "Only the account owner or an HR Head can change the branding." };
  const name = str(f, "brand_name");
  const colour = str(f, "colour");
  const logo = str(f, "logo_data");
  if (!name || name.length > 120) return { error: "Enter the name to show (up to 120 letters)." };
  if (!/^#[0-9a-fA-F]{6}$/.test(colour)) return { error: "Choose a colour." };
  const patch: Record<string, unknown> = { brand_name: name, colour };
  if (f.get("clear_logo") === "on") patch.logo_data = null;
  else if (logo) {
    if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo) || logo.length > 300000) return { error: "The logo must be a PNG, JPEG or WebP picture under 200 KB." };
    patch.logo_data = logo;
  }
  const { error } = await loose(ctx.db).from("settings").update(patch).eq("org_id", ctx.org.id);
  return error ? { error: friendly(error.message) } : done("Branding saved.");
}

// ------------------------------------------------------------ locations
export async function addLocation(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const name = str(f, "name");
  const state = str(f, "state");
  if (!name || name.length > 120) return { error: "Enter the location name." };
  if (!state) return { error: "Choose the state (it decides Professional Tax)." };
  const { error } = await loose(ctx.db).from("location").insert({ org_id: ctx.org.id, name, state });
  if (error?.message.includes("location_org_name")) return { error: "A location with this name already exists." };
  return error ? { error: friendly(error.message) } : done("Location added.");
}

export async function removeLocation(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = Number(str(f, "id"));
  if (!Number.isInteger(id)) return { error: "Location not found." };
  const { error } = await loose(ctx.db).from("location").delete().eq("org_id", ctx.org.id).eq("id", id).eq("is_head_office", false);
  return error ? { error: friendly(error.message) } : done("Location removed.");
}

// ------------------------------------------------------------ calendar and set-up
export async function saveCalendar(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isOwner && !ctx.isHrHead) return { error: "Only the account owner or an HR Head can change this." };
  const leaveYear = str(f, "leave_year");
  const fy = Number(str(f, "fy_start_month"));
  const state = str(f, "default_state");
  const weekOffs = f.getAll("week_offs").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
  if (!["calendar", "financial", "academic"].includes(leaveYear)) return { error: "Choose the leave year." };
  if (!Number.isInteger(fy) || fy < 1 || fy > 12) return { error: "Choose the month the financial year starts." };
  const { error } = await loose(ctx.db).from("settings")
    .update({ leave_year: leaveYear, fy_start_month: fy, default_state: state || null, week_offs: [...new Set(weekOffs)] })
    .eq("org_id", ctx.org.id);
  return error ? { error: friendly(error.message) } : done("Saved.");
}

// One name per line (or comma separated), added in one go; names already there are skipped.
export async function addMany(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const table = str(f, "table");
  if (table !== "department" && table !== "designation") return { error: "Unknown list." };
  const names = [...new Set(str(f, "names").split(/[\n,]+/).map((s) => s.trim()).filter(Boolean))];
  if (!names.length) return { error: "Type at least one name." };
  if (names.length > 60 || names.some((n) => n.length > 120)) return { error: "Add up to 60 names at a time, each under 120 letters." };
  const { error } = await loose(ctx.db).from(table).upsert(names.map((name) => ({ org_id: ctx.org.id, name })), { onConflict: "org_id,name", ignoreDuplicates: true });
  return error ? { error: friendly(error.message) } : done(`${names.length} added.`);
}

export async function finishSetup(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const go = str(f, "go");
  const { error } = await loose(ctx.db).from("settings").update({ onboarding_done: true, onboarding_step: 6 }).eq("org_id", ctx.org.id);
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { go: go.startsWith("/") && !go.startsWith("//") && !go.startsWith("/\\") && !go.startsWith("/setup") ? go : "/home" };
}

// ------------------------------------------------------------ roles
export async function grantRole(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const email = str(f, "email").toLowerCase();
  const role = str(f, "role");
  if ((ctx.email ?? "").toLowerCase().endsWith("@hr-demo.example.test")) return { error: "This is a demo login, so this change is switched off." };
  if (!EMAIL.test(email)) return { error: "Enter the person's email address." };
  if (!ROLES.includes(role)) return { error: "Choose a role." };
  if (!(ctx.isOwner || (ctx.isHrHead && role !== "hr_head"))) {
    return { error: role === "hr_head" ? "Only the account owner can make an HR Head." : "Only the account owner or an HR Head can give roles." };
  }
  const args = { p_org: ctx.org.id, p_email: email, p_role: role };
  // Always make sure the login exists first (the person signs in with Google using this email), so the answer
  // is the same whether or not the email was known before.
  const made = await serviceClient("core").auth.admin.createUser({ email, email_confirm: true });
  if (made.error && !/already|registered|exists/i.test(made.error.message)) return { error: "Could not add that person. Check the email address." };
  const { error } = await loose(ctx.db).rpc("grant_role", args);
  // One answer whether or not the email already has a login, so this form cannot be used to find out.
  return error ? { error: friendly(error.message) } : done("Role given.");
}

// The owner is not HR Head by default; in a small organisation they can take the role on purpose (it is logged).
export async function takeHrHead(): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isOwner) return { error: "Only the account owner can do this." };
  const { error } = await loose(ctx.db).rpc("take_hr_head", { p_org: ctx.org.id });
  return error ? { error: friendly(error.message) } : done("You are now an HR Head. This is recorded in the change log.");
}

export async function revokeRole(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const user = str(f, "user");
  const role = str(f, "role");
  if (!/^[0-9a-f-]{36}$/.test(user) || !ROLES.includes(role)) return { error: "Role not found." };
  const { error } = await loose(ctx.db).rpc("revoke_role", { p_org: ctx.org.id, p_user: user, p_role: role });
  return error ? { error: friendly(error.message) } : done("Role removed.");
}

// ------------------------------------------------------------ plan
export async function choosePlan(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const plan = str(f, "plan");
  if (!ctx.isOwner) return { error: "Only the account owner can change the plan." };
  const { error } = await loose(ctx.db).rpc("choose_plan", { p_org: ctx.org.id, p_plan: plan });
  return error ? { error: friendly(error.message) } : done("Plan changed. It applies from your next invoice.");
}
