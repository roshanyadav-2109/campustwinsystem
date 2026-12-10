"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";
import type { RevealResult } from "./developer/dev-forms";

// Request types, forms, teams, assignment rules, canned replies, macros and requester keys (package B). Everything runs on the
// signed-in person's session; row security lets only desk admins change configuration (people may keep their own personal canned
// replies and macros).
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : null);
const ok = (m: string): ActionResult => { revalidatePath("/", "layout"); return { ok: m }; };

async function admin() {
  const ctx = await getCtx();
  // the IT coordinator (0976) too: row security decides which tables they may change (types, forms, teams; not rules or canned replies)
  if (!ctx.isDeskAdmin && !ctx.isAdmin && !ctx.it) throw new Error("Only a desk admin can change this.");
  return { ctx, db: loose(ctx.db) };
}
async function member() {
  const ctx = await getCtx();
  if (!ctx.canWork) throw new Error("You cannot change this.");
  return { ctx, db: loose(ctx.db) };
}
const run = async (fn: () => Promise<ActionResult>): Promise<ActionResult> => { try { return await fn(); } catch (e) { return { error: friendly(e instanceof Error ? e.message : null) }; } };

export async function installStarter(): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await admin();
    const { data, error } = await db.rpc("install_starter", { p_org: ctx.org.id });
    if (error) return { error: friendly(error.message) };
    const r = data as { teams: number; types: number };
    return ok(r.types || r.teams ? `Added ${r.types} request types and ${r.teams} teams.` : "The starter set was already installed.");
  });
}

// ------------------------------------------------------------ types
export async function saveType(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await admin();
    const id = num(str(f, "id"));
    const row = {
      name: str(f, "name"), kind: str(f, "kind") || "request", description: str(f, "description") || null, audience: str(f, "audience") || "anyone",
      confidential: f.get("confidential") === "on", anonymous_allowed: f.get("anonymous_allowed") === "on", allow_media: f.get("allow_media") === "on",
      form_id: num(str(f, "form_id")), default_team_id: num(str(f, "default_team_id")), default_priority: str(f, "default_priority") || "normal",
      public: f.get("public") === "on", active: f.get("active") === "on" || !id, workflow_id: num(str(f, "workflow_id")), sort: Number(str(f, "sort")) || 0,
      // grievances (0905): days before an unresolved case moves up, and the committee confidential cases go to
      stage_days: Math.min(90, Math.max(1, Number(str(f, "stage_days")) || 7)), committee_id: num(str(f, "committee_id")),
    };
    if (!row.name) return { error: "Give the request type a name." };
    const q = id ? db.from("ticket_type").update(row).eq("org_id", ctx.org.id).eq("id", id) : db.from("ticket_type").insert({ org_id: ctx.org.id, ...row });
    const { error } = await q;
    return error ? { error: friendly(error.message) } : ok(id ? "Saved." : "Request type added.");
  });
}

// ------------------------------------------------------------ forms
export async function addForm(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await admin();
    if (!str(f, "name")) return { error: "Give the form a name." };
    const { error } = await db.from("form").insert({ org_id: ctx.org.id, name: str(f, "name") });
    return error ? { error: friendly(error.message) } : ok("Form added.");
  });
}
export async function addField(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await admin();
    const kind = str(f, "kind");
    const options = str(f, "options").split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 50);
    const sk = str(f, "show_key"), sv = str(f, "show_eq");
    if (["select", "multiselect"].includes(kind) && options.length < 2) return { error: "Give at least two options, one per line." };
    const key = str(f, "key").toLowerCase();
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) return { error: "The key is letters, digits and underscores, starting with a letter." };
    const { error } = await db.from("form_field").insert({
      org_id: ctx.org.id, form_id: num(str(f, "form_id")), key, label: str(f, "label"), kind, required: f.get("required") === "on", options,
      show_if: sk && sv ? { key: sk, eq: sv } : null, help: str(f, "help") || null, sort: Number(str(f, "sort")) || 100,
    });
    return error ? { error: friendly(error.message) } : ok("Field added.");
  });
}
export async function toggleField(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await admin();
    const { error } = await db.from("form_field").update({ active: str(f, "active") === "1" }).eq("org_id", ctx.org.id).eq("id", num(str(f, "id")) ?? -1);
    return error ? { error: friendly(error.message) } : ok("Saved.");
  });
}

// ------------------------------------------------------------ teams
export async function saveTeam(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await admin();
    const id = num(str(f, "id"));
    const lead = str(f, "lead_user");
    // a campus picked from the list (0893, help desks serving two or more campuses) or the old free text
    const cid = Number(str(f, "campus_id"));
    const campus = f.has("campus_id") ? { campus_id: Number.isSafeInteger(cid) && cid > 0 ? cid : null, campus_ref: null } : { campus_ref: str(f, "campus_ref") || null };
    const row = { name: str(f, "name"), department: str(f, "department") || null, ...campus, lead_user: /^[0-9a-f-]{36}$/i.test(lead) ? lead : null, active: id ? f.get("active") === "on" : true };
    if (!row.name) return { error: "Give the team a name." };
    const { error } = id ? await db.from("team_unit").update(row).eq("org_id", ctx.org.id).eq("id", id) : await db.from("team_unit").insert({ org_id: ctx.org.id, ...row });
    return error ? { error: friendly(error.message) } : ok(id ? "Saved." : "Team added.");
  });
}
export async function addTeamPerson(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await getCtx().then(async (c) => ({ ctx: c, db: loose(c.db) }));
    const team = num(str(f, "team_id")), user = str(f, "user_id");
    if (!team || !/^[0-9a-f-]{36}$/i.test(user)) return { error: "Choose a person." };
    const { error } = await db.from("team_member").insert({ org_id: ctx.org.id, team_id: team, user_id: user });
    return error ? { error: friendly(error.message) } : ok("Added to the team.");
  });
}
export async function removeTeamPerson(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await getCtx().then(async (c) => ({ ctx: c, db: loose(c.db) }));
    const { error } = await db.from("team_member").delete().eq("org_id", ctx.org.id).eq("team_id", num(str(f, "team_id")) ?? -1).eq("user_id", str(f, "user_id"));
    return error ? { error: friendly(error.message) } : ok("Removed from the team.");
  });
}

// ------------------------------------------------------------ assignment rules
export async function saveRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await admin();
    const match: Record<string, unknown> = {};
    for (const k of ["type_id", "category_id"]) { const n = num(str(f, k)); if (n) match[k] = n; }
    for (const k of ["kind", "priority", "source", "campus"]) if (str(f, k)) match[k] = str(f, k);
    const kw = str(f, "keywords").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 20);
    if (kw.length) match.keywords = kw;
    const action = str(f, "action");
    const user = str(f, "user_id");
    const { error } = await db.from("assign_rule").insert({
      org_id: ctx.org.id, name: str(f, "name"), sort: Number(str(f, "sort")) || 100, match, action, team_id: num(str(f, "team_id")), user_id: action === "user" && /^[0-9a-f-]{36}$/i.test(user) ? user : null,
    });
    return error ? { error: /check constraint/.test(error.message) ? "A team is needed (or a person, for assign-to-person)." : friendly(error.message) } : ok("Rule added. Rules run in order; the first match wins.");
  });
}
export async function removeRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await admin();
    const { error } = await db.from("assign_rule").delete().eq("org_id", ctx.org.id).eq("id", num(str(f, "id")) ?? -1);
    return error ? { error: friendly(error.message) } : ok("Rule removed.");
  });
}

// ------------------------------------------------------------ canned replies and macros
export async function saveCanned(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await member();
    const scope = str(f, "scope") || "personal";
    const { error } = await db.from("canned").insert({ org_id: ctx.org.id, name: str(f, "name"), body: str(f, "body"), scope, team_id: scope === "team" ? num(str(f, "team_id")) : null, owner_id: ctx.userId });
    return error ? { error: friendly(error.message) } : ok("Canned reply saved.");
  });
}
export async function removeCanned(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await member();
    const { error } = await db.from("canned").delete().eq("org_id", ctx.org.id).eq("id", num(str(f, "id")) ?? -1);
    return error ? { error: friendly(error.message) } : ok("Removed.");
  });
}
export async function saveMacro(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await member();
    const scope = str(f, "scope") === "org" ? "org" : "personal";
    const { error } = await db.from("macro").insert({
      org_id: ctx.org.id, name: str(f, "name"), reply_body: str(f, "reply_body") || null, internal_note: str(f, "internal_note") || null, set_status: str(f, "set_status") || null,
      set_priority: str(f, "set_priority") || null, assign_team_id: num(str(f, "assign_team_id")), assign_me: f.get("assign_me") === "on",
      add_tags: str(f, "add_tags").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 5), scope, owner_id: ctx.userId,
    });
    return error ? { error: /check constraint/.test(error.message) ? "A macro needs at least one action." : friendly(error.message) } : ok("Macro saved.");
  });
}
export async function removeMacro(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await member();
    const { error } = await db.from("macro").delete().eq("org_id", ctx.org.id).eq("id", num(str(f, "id")) ?? -1);
    return error ? { error: friendly(error.message) } : ok("Removed.");
  });
}

// ------------------------------------------------------------ requester keys and embed origins
export async function createRequesterKey(_: RevealResult, f: FormData): Promise<RevealResult> {
  try {
    const { ctx, db } = await admin();
    const days = Number(f.get("days") ?? 0), rate = Number(f.get("rate") ?? 120);
    const ips = str(f, "ips").split(/[\s,]+/).filter(Boolean).slice(0, 20);
    const { data, error } = await db.rpc("requester_key_create", { p_org: ctx.org.id, p_name: str(f, "name"), p_ip_allow: ips, p_expires: days > 0 ? new Date(Date.now() + days * 864e5).toISOString() : null, p_rate: Number.isFinite(rate) ? Math.round(rate) : 120 });
    if (error) return { error: friendly(error.message) };
    revalidatePath("/", "layout");
    return { ok: "Key created", reveal: { label: "Your new requester key (keep it on your server)", value: String((data as { key: string }).key) } };
  } catch (e) { return { error: friendly(e instanceof Error ? e.message : null) }; }
}
export async function revokeRequesterKey(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await admin();
    const { error } = await db.rpc("requester_key_revoke", { p_org: ctx.org.id, p_id: num(str(f, "id")) });
    return error ? { error: friendly(error.message) } : ok("Key revoked. It stops working at once.");
  });
}
export async function saveEmbed(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await admin();
    const list = str(f, "origins").split(/[\s,]+/).filter(Boolean);
    if (list.some((o) => !/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(o))) return { error: "Each website is written like https://www.example.edu (https, no path)." };
    const { error } = await db.from("settings").update({ portal_origins: list.slice(0, 10), reopen_days: Math.min(90, Math.max(0, Number(str(f, "reopen_days")) || 0)) }).eq("org_id", ctx.org.id);
    return error ? { error: friendly(error.message) } : ok("Saved.");
  });
}

// 0653: who sees ordinary requests (team scope) and how long a resolved request stays open before it closes
export async function saveQueueRules(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await admin();
    const days = Math.min(90, Math.max(0, Number(str(f, "close_after_days")) || 0));
    const { error } = await db.from("settings").update({ close_after_days: days }).eq("org_id", ctx.org.id);
    if (error) return { error: friendly(error.message) };
    const r = await db.rpc("set_team_scoped", { p_org: ctx.org.id, p_on: f.get("team_scoped") === "on" });
    return r.error ? { error: friendly(r.error.message) } : ok("Saved.");
  });
}
