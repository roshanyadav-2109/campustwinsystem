"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Set-up writes (admissions head). The database functions check the role and the plan again (1040, 1041).
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const done = (ok: string): ActionResult => { revalidatePath("/", "layout"); return { ok }; };
const lines = (s: string) => [...new Set(s.split(/[\n,]/).map((x) => x.trim()).filter(Boolean))].slice(0, 200);

export async function saveProgramme(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes programmes." };
  const p = {
    id: str(f, "id") || null, code: str(f, "code"), name: str(f, "name"), level: str(f, "level"), campus: str(f, "campus"), department: str(f, "department"),
    duration_years: str(f, "duration_years"), intake: str(f, "intake"), app_fee: str(f, "app_fee"), is_open: f.get("is_open") === "on",
    eligibility: str(f, "eligibility"), sort: str(f, "sort"),
  };
  if (!p.code || !p.name) return { error: "Enter the code and the name." };
  const { error } = await loose(ctx.db).rpc("save_programme", { p_org: ctx.org.id, p });
  return error ? { error: friendly(error.message) } : done(p.id ? "Programme saved." : "Programme added.");
}

export async function saveSource(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes sources." };
  const p = {
    id: str(f, "id") || null, kind: str(f, "kind"), name: str(f, "name"), campaign: str(f, "campaign"), utm_source: str(f, "utm_source"),
    utm_medium: str(f, "utm_medium"), utm_campaign: str(f, "utm_campaign"), cost: str(f, "cost"), starts_on: str(f, "starts_on"), ends_on: str(f, "ends_on"),
    is_active: f.get("is_active") === "on",
  };
  if (p.name.length < 2) return { error: "Give the source a name." };
  const { error } = await loose(ctx.db).rpc("save_source", { p_org: ctx.org.id, p });
  return error ? { error: friendly(error.message) } : done(p.id ? "Source saved." : "Source added.");
}

export async function newSourceKey(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = Number(str(f, "id"));
  if (!Number.isInteger(id) || id <= 0) return { error: "Source not found." };
  const { error } = await loose(ctx.db).rpc("new_source_key", { p_org: ctx.org.id, p_source: id });
  return error ? { error: friendly(error.message) } : done("New key made. Update the landing page or lead feed with it.");
}

export async function saveRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes assignment rules." };
  const counsellors = f.getAll("counsellors").map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  const p = { id: str(f, "id") || null, name: str(f, "name"), programme_id: str(f, "programme_id"), campus: str(f, "campus"), source_id: str(f, "source_id"), counsellors, is_active: f.get("is_active") !== "off" };
  if (p.name.length < 2) return { error: "Give the rule a name." };
  if (!counsellors.length) return { error: "Tick at least one counsellor." };
  const { error } = await loose(ctx.db).rpc("save_assign_rule", { p_org: ctx.org.id, p });
  return error ? { error: friendly(error.message) } : done("Rule saved.");
}

export async function deleteRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = Number(str(f, "id"));
  if (!Number.isInteger(id) || id <= 0) return { error: "Rule not found." };
  const { error } = await loose(ctx.db).rpc("delete_assign_rule", { p_org: ctx.org.id, p_id: id });
  return error ? { error: friendly(error.message) } : done("Rule removed.");
}

export async function saveSettings(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes the settings." };
  const p = {
    display_name: str(f, "display_name"), brand_name: str(f, "brand_name"), org_kind: str(f, "org_kind"), campuses: lines(str(f, "campuses")),
    departments: lines(str(f, "departments")), contact_email: str(f, "contact_email"), phone: str(f, "phone"), address: str(f, "address"),
    website: str(f, "website"), consent_text: str(f, "consent_text"),
  };
  if (p.website && !p.website.startsWith("https://")) return { error: "The website must start with https://" };
  const { error } = await loose(ctx.db).rpc("save_settings", { p_org: ctx.org.id, p });
  return error ? { error: friendly(error.message) } : done("Settings saved.");
}

export async function saveCycle(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes admission sessions." };
  const p = { id: str(f, "id") || null, name: str(f, "name"), opens_on: str(f, "opens_on"), closes_on: str(f, "closes_on"), is_current: f.get("is_current") === "on" };
  if (p.name.length < 2) return { error: "Name the session, for example 2027-28." };
  const { error } = await loose(ctx.db).rpc("save_cycle", { p_org: ctx.org.id, p });
  return error ? { error: friendly(error.message) } : done("Session saved.");
}

export async function newPublicCode(): Promise<ActionResult> {
  const ctx = await getCtx();
  const { error } = await loose(ctx.db).rpc("new_public_code", { p_org: ctx.org.id });
  return error ? { error: friendly(error.message) } : done("New public address made. Update the links on your website.");
}
