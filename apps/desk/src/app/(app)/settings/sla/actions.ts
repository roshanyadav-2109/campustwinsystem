"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { DAYS, parseHolidays, validTime, type Weekly } from "@/lib/sla";
import type { ActionResult } from "@/components/action-form";

// Service-level settings run with the signed-in person's own session; row security lets only desk admins write.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => { const s = str(f, k); return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN; };
const idOrNull = (f: FormData, k: string) => { const s = str(f, k); return /^\d+$/.test(s) ? Number(s) : null; };
const done = (ok: string): ActionResult => { revalidatePath("/settings", "layout"); return { ok }; };
async function admin() {
  const ctx = await getCtx();
  return ctx.isAdmin || ctx.it ? ctx : null;
}
const NO: ActionResult = { error: "Only a desk admin can change service levels." };

export async function installDefaults(): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NO;
  const { error } = await loose(ctx.db).rpc("sla_install_defaults", { p_org: ctx.org.id });
  return error ? { error: friendly(error.message) } : done("Starter policies added from your current deadlines.");
}

export async function savePolicy(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NO;
  const id = idOrNull(f, "id");
  const name = str(f, "name");
  const respond = Math.round(num(f, "respond_hours") * 60), resolve = Math.round(num(f, "resolve_hours") * 60);
  if (!name) return { error: "Give the policy a name." };
  if (!(respond >= 1) || !(resolve >= 1)) return { error: "Enter the hours for the first reply and for resolution." };
  if (resolve < respond) return { error: "Resolution cannot be due before the first reply." };
  const priority = str(f, "match_priority");
  if (priority && !["low", "normal", "high", "urgent"].includes(priority)) return { error: "Choose a valid priority." };
  const row = {
    org_id: ctx.org.id, name, position: Math.max(1, Math.min(9999, Math.round(num(f, "position")) || 100)),
    match_priority: priority || null, match_type_id: idOrNull(f, "match_type_id"), match_team_id: idOrNull(f, "match_team_id"),
    respond_minutes: respond, resolve_minutes: resolve, business_hours_id: idOrNull(f, "business_hours_id"),
    pause_on: f.getAll("pause_on").map(String).filter((s) => ["waiting", "on_hold"].includes(s)).flatMap((s) => (s === "waiting" ? ["waiting", "waiting_on_requester"] : [s])),
    active: f.get("active") === "1",
  };
  const t = loose(ctx.db).from("sla_policy");
  const { error } = id ? await t.update(row).eq("id", id).eq("org_id", ctx.org.id) : await t.insert(row);
  return error ? { error: friendly(error.message) } : done(id ? "Policy saved." : "Policy added.");
}

export async function deletePolicy(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NO;
  const { error } = await loose(ctx.db).from("sla_policy").delete().eq("id", idOrNull(f, "id") ?? -1).eq("org_id", ctx.org.id);
  return error ? { error: friendly(error.message) } : done("Policy removed. Open requests keep their current deadlines.");
}

export async function addRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NO;
  const trigger = str(f, "trigger"), to = str(f, "to"), action = str(f, "action") || "notify";
  const row: Record<string, unknown> = {
    org_id: ctx.org.id, policy_id: idOrNull(f, "policy_id"), clock: str(f, "clock") === "respond" ? "respond" : "resolve",
    level: Math.max(1, Math.min(5, Math.round(num(f, "level")) || 1)), trigger, action,
  };
  if (!row.policy_id) return { error: "Choose the policy." };
  if (!["pct_elapsed", "breached"].includes(trigger) || !["notify", "reassign", "raise_priority"].includes(action)) return { error: "Choose when and what to do." };
  if (trigger === "pct_elapsed") {
    const pct = Math.round(num(f, "pct"));
    if (!(pct >= 1 && pct <= 200)) return { error: "Enter the percent of time used, for example 75." };
    row.pct = pct;
  }
  if (to === "team_lead") row.to_kind = "team_lead";
  else if (to.startsWith("role:") && ["desk_admin", "team_lead", "agent"].includes(to.slice(5))) { row.to_kind = "role"; row.to_role = to.slice(5); }
  else if (to.startsWith("team:") && /^\d+$/.test(to.slice(5))) { row.to_kind = "team"; row.to_team = Number(to.slice(5)); }
  else if (to.startsWith("user:") && /^[0-9a-f-]{36}$/.test(to.slice(5))) { row.to_kind = "user"; row.to_user = to.slice(5); }
  else return { error: "Choose who it goes to." };
  if (action === "reassign" && row.to_kind === "role") return { error: "Reassign to a person, a team or the team lead." };
  const { error } = await loose(ctx.db).from("escalation_rule").insert(row);
  return error ? { error: friendly(error.message) } : done("Escalation added.");
}

export async function toggleRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NO;
  const { error } = await loose(ctx.db).from("escalation_rule").update({ active: f.get("active") === "1" }).eq("id", idOrNull(f, "id") ?? -1).eq("org_id", ctx.org.id);
  return error ? { error: friendly(error.message) } : done("Saved.");
}

export async function deleteRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NO;
  const { error } = await loose(ctx.db).from("escalation_rule").delete().eq("id", idOrNull(f, "id") ?? -1).eq("org_id", ctx.org.id);
  return error ? { error: friendly(error.message) } : done("Escalation removed.");
}

// ------------------------------------------------------------ business hours and holidays
export async function saveHours(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NO;
  const id = idOrNull(f, "id"), name = str(f, "name");
  if (!name) return { error: "Give the calendar a name." };
  const weekly: Weekly = {};
  for (const [k, label] of DAYS) {
    if (f.get(`on_${k}`) !== "1") continue;
    const a = str(f, `from_${k}`), b = str(f, `to_${k}`);
    if (!validTime(a) || !validTime(b) || a >= b) return { error: `${label}: choose a start time before the end time.` };
    weekly[k] = [[a, b]];
  }
  const tz = str(f, "timezone") || "Asia/Kolkata";
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); } catch { return { error: "That time zone is not known." }; }
  const row = { org_id: ctx.org.id, name, weekly, timezone: tz };
  const t = loose(ctx.db).from("business_hours");
  const { error } = id ? await t.update(row).eq("id", id).eq("org_id", ctx.org.id) : await t.insert(row);
  return error ? { error: friendly(error.message) } : done(id ? "Working hours saved." : "Working hours added.");
}

export async function deleteHours(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NO;
  const { error } = await loose(ctx.db).from("business_hours").delete().eq("id", idOrNull(f, "id") ?? -1).eq("org_id", ctx.org.id);
  return error ? { error: friendly(error.message) } : done("Calendar removed. Policies that used it now count round the clock.");
}

export async function addHoliday(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NO;
  const day = str(f, "day"), name = str(f, "name");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !name) return { error: "Enter the date and what it is." };
  const { error } = await loose(ctx.db).from("holiday").insert({ org_id: ctx.org.id, day, name: name.slice(0, 120), business_hours_id: idOrNull(f, "business_hours_id") });
  return error ? { error: friendly(error.code === "23505" ? "That day is already listed." : error.message) } : done("Holiday added.");
}

export async function importHolidays(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NO;
  const { rows, bad } = parseHolidays(str(f, "list").slice(0, 20000));
  if (bad.length) return { error: `Could not read: ${bad.slice(0, 3).join(" | ")}${bad.length > 3 ? ` and ${bad.length - 3} more` : ""}. Use one line per holiday: 2026-01-26, Republic Day.` };
  if (!rows.length) return { error: "Paste at least one line." };
  if (rows.length > 400) return { error: "Import up to 400 days at a time." };
  const hours = idOrNull(f, "business_hours_id");
  // the unique index is on an expression (no calendar = 0), so rows go in one by one and days already listed are skipped
  let added = 0;
  for (const r of rows) {
    const { error } = await loose(ctx.db).from("holiday").insert({ org_id: ctx.org.id, business_hours_id: hours, day: r.day, name: r.name });
    if (!error) added++;
  }
  return done(`${added} holiday${added === 1 ? "" : "s"} added${added < rows.length ? " (days already listed were skipped)" : ""}.`);
}

export async function deleteHoliday(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NO;
  const { error } = await loose(ctx.db).from("holiday").delete().eq("id", idOrNull(f, "id") ?? -1).eq("org_id", ctx.org.id);
  return error ? { error: friendly(error.message) } : done("Holiday removed.");
}
