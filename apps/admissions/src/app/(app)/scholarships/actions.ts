"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Scholarships (1057). The database checks who may do each thing.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const idOf = (f: FormData, k: string) => { const v = str(f, k); return /^\d{1,18}$/.test(v) ? Number(v) : null; };

export async function saveScholarship(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const keys = f.getAll("rule_key").map(String), ops = f.getAll("rule_op").map(String), vals = f.getAll("rule_value").map(String), labels = f.getAll("rule_label").map(String);
  const rules = keys.map((k, i) => ({ key: k.trim(), op: ops[i], value: (vals[i] ?? "").trim(), label: (labels[i] ?? "").trim() || undefined })).filter((r) => r.key);
  const docs = f.getAll("doc_label").map(String).map((l) => ({ label: l.trim(), required: true })).filter((d) => d.label);
  const p = {
    id: idOf(f, "id"), name: str(f, "name"), kind: str(f, "kind"), about: str(f, "about"), award_kind: str(f, "award_kind"), award_value: str(f, "award_value"), years: str(f, "years"),
    renewal: str(f, "renewal"), seats: str(f, "seats"), budget: str(f, "budget").replace(/[, ]/g, ""), programme_ids: f.getAll("programme_ids").map(String), rules, docs,
    committee: f.getAll("committee").map(String), opens_on: str(f, "opens_on"), closes_on: str(f, "closes_on"), status: str(f, "status"),
  };
  if (p.name.length < 2) return { error: "Name the scholarship." };
  if (!(Number(p.award_value) > 0)) return { error: "Give the amount or percent." };
  const { data, error } = await loose(ctx.db).rpc("save_scholarship", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/scholarships");
  return p.id ? { ok: "Saved." } : { ok: "Scholarship added.", go: `/scholarships/${data}` };
}

export async function voteScholarship(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = idOf(f, "id"), sch = idOf(f, "sch");
  if (!id) return { error: "Not found." };
  const { error } = await loose(ctx.db).rpc("scholarship_vote", { p_org: ctx.org.id, p_id: id, p_vote: str(f, "vote"), p_note: str(f, "note") });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/scholarships/${sch}`);
  return { ok: "Vote saved." };
}

export async function decideScholarship(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = idOf(f, "id"), sch = idOf(f, "sch");
  if (!id) return { error: "Not found." };
  const p = { decision: str(f, "decision"), award_kind: str(f, "award_kind"), award_value: str(f, "award_value"), years: str(f, "years"), renewal: str(f, "renewal"), reason: str(f, "reason") };
  const { error } = await loose(ctx.db).rpc("scholarship_decide", { p_org: ctx.org.id, p_id: id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/scholarships/${sch}`);
  return { ok: p.decision === "award" ? "Awarded. It is on the offer letter." : "Not awarded." };
}

export async function addToScholarship(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const sch = idOf(f, "sch"), no = str(f, "app_no").toUpperCase();
  if (!sch || no.length < 3) return { error: "Type the application number." };
  const { data: a } = await loose(ctx.db).from("application").select("id").eq("org_id", ctx.org.id).eq("app_no", no).maybeSingle();
  if (!a) return { error: "No application with that number." };
  const { error } = await loose(ctx.db).rpc("scholarship_add", { p_org: ctx.org.id, p_scholarship: sch, p_app: (a as { id: number }).id });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/scholarships/${sch}`);
  return { ok: "Added." };
}
