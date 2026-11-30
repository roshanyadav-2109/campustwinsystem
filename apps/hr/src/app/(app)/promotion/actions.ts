"use server";
import { revalidatePath } from "next/cache";
import { actor, done, intOrNull, isDay, numOrNull, str } from "@/lib/act";
import { friendly } from "@/lib/format";
import { deleteOrQueue, noteUpload } from "@/lib/r2-queue";
import { discardIssued, headObject, issuedTo, presignPut, sealKey, storageReady } from "@/lib/r2";
import { EVIDENCE_MAX, EVIDENCE_TYPES, promoKey, promoKeyBelongs } from "@/lib/recruit";
import type { ActionResult } from "@/components/action-form";

// ------------------------------------------------------------ templates (HR)
// Sections, one per line:  key | Title | score or narrative | minimum | maximum
// Rules and committee stages: one per line.
function parseSections(text: string): { sections?: object[]; error?: string } {
  const out: object[] = [];
  const keys = new Set<string>();
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const [key, title, kind, min, max] = line.split("|").map((x) => x.trim());
    if (!key || !title || !/^[a-z0-9_]{1,30}$/.test(key)) return { error: `Each section needs a short key (letters, digits, underscore) and a title: "${line.slice(0, 40)}"` };
    if (kind !== "score" && kind !== "narrative") return { error: `The kind of "${title}" must be score or narrative.` };
    if (keys.has(key)) return { error: `The key "${key}" is used twice.` };
    keys.add(key);
    const lo = min ? Number(min) : null;
    const hi = max ? Number(max) : null;
    if ((min && Number.isNaN(lo)) || (max && Number.isNaN(hi))) return { error: `Check the minimum and maximum of "${title}".` };
    out.push(kind === "score" ? { key, title, kind, min: lo, max: hi } : { key, title, kind });
  }
  return { sections: out };
}

export async function saveTemplate(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org, isHr } = await actor();
  if (!isHr) return { error: "Only HR can change promotion templates." };
  const id = intOrNull(str(f, "id"));
  const name = str(f, "name");
  if (!name) return { error: "Give the template a name." };
  const parsed = parseSections(str(f, "sections"));
  if (parsed.error) return { error: parsed.error };
  const rules = str(f, "rules").split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 30);
  const stages = str(f, "stages").split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 10).map((n) => ({ name: n.slice(0, 100) }));
  const years = numOrNull(str(f, "min_years")) ?? 0;
  if (years < 0 || years > 40) return { error: "Years in the level can be 0 to 40." };
  const fmt = str(f, "format");
  const row = {
    name, format: ["api", "qualitative", "custom"].includes(fmt) ? fmt : "custom", from_level: str(f, "from_level") || null, to_level: str(f, "to_level") || null,
    min_years: years, note: str(f, "note") || null, sections: parsed.sections, rules, stages, active: id ? f.get("active") === "on" : true,
  };
  const res = id ? await ldb.from("promotion_template").update(row).eq("org_id", org.id).eq("id", id)
                 : await ldb.from("promotion_template").insert({ org_id: org.id, ...row });
  return res.error ? { error: res.error.message.includes("duplicate") ? "A template with this name already exists." : friendly(res.error.message) } : done("Saved.");
}

// ------------------------------------------------------------ cases
export async function openCase(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, employeeId, isHr } = await actor();
  const emp = isHr ? intOrNull(str(f, "employee_id")) ?? employeeId : employeeId;
  const tpl = intOrNull(str(f, "template_id"));
  if (!emp || !tpl) return { error: "Choose the person and the template." };
  const { data, error } = await ldb.rpc("open_promotion_case", { p_employee: emp, p_template: tpl, p_override_note: isHr ? str(f, "override_note") || null : null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { go: `/promotion/${data}` };
}

// Claims arrive as score_<key>, text_<key>; declarations as rule_<index>.
export async function saveClaims(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "case_id"));
  if (!id) return { error: "Not found." };
  const claims: Record<string, { score?: number | null; text?: string }> = {};
  const rules: Record<string, boolean> = {};
  for (const [k] of f.entries()) {
    let m = /^score_([a-z0-9_]+)$/.exec(k);
    if (m) { claims[m[1]] = { ...claims[m[1]], score: numOrNull(str(f, k)) }; continue; }
    m = /^text_([a-z0-9_]+)$/.exec(k);
    if (m) claims[m[1]] = { ...claims[m[1]], text: str(f, k).slice(0, 6000) };
    m = /^rule_(\d+)$/.exec(k);
    if (m) rules[m[1]] = true;
  }
  const { error } = await ldb.rpc("save_promotion_claims", { p_case: id, p_claims: claims, p_rules: rules });
  if (error) return { error: friendly(error.message) };
  if (str(f, "intent") === "submit") {
    const r = await ldb.rpc("submit_promotion_case", { p_case: id });
    if (r.error) return { error: friendly(r.error.message) };
    revalidatePath("/", "layout");
    return { go: `/promotion/${id}`, ok: "Submitted." };
  }
  return done("Saved.");
}

export async function withdrawCase(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "case_id"));
  if (!id) return { error: "Not found." };
  const { error } = await ldb.rpc("withdraw_promotion_case", { p_case: id });
  return error ? { error: friendly(error.message) } : done("Withdrawn.");
}

// ------------------------------------------------------------ evidence
export async function prepareEvidence(caseId: number, contentType: string, size: number): Promise<{ error: string } | { url: string; key: string }> {
  const { org, ldb, userId } = await actor();
  if (!storageReady()) return { error: "File storage is not set up yet." };
  if (!EVIDENCE_TYPES.includes(contentType)) return { error: "Upload a PDF, Word file or image." };
  if (!Number.isFinite(size) || size <= 0 || size > EVIDENCE_MAX) return { error: "A file can be up to 10 MB." };
  const { data } = await ldb.from("promotion_case").select("id, status").eq("id", caseId).maybeSingle();   // row security: only the person, HR or a committee member
  if (!data || !["draft", "submitted", "committee"].includes(data.status)) return { error: "You cannot add files to this file." };
  const key = await sealKey(promoKey(org.id, caseId, contentType), userId);
  await noteUpload(ldb, org.id, key);
  return { key, url: await presignPut(key, contentType, size) };
}

export async function finishEvidence(input: { caseId: number; key: string; section: string; title: string; contentType: string }): Promise<ActionResult> {
  const { ldb, org, userId } = await actor();
  if (typeof input.key !== "string" || !promoKeyBelongs(input.key, org.id, input.caseId) || !(await issuedTo(input.key, userId))) return { error: "That file does not belong here." };
  // Access first (row security: only the person, HR or a committee member sees the case), storage after.
  const { data: kase } = await ldb.from("promotion_case").select("id, status").eq("id", input.caseId).maybeSingle();
  if (!kase || !["draft", "submitted", "committee"].includes(kase.status)) return { error: "You cannot add files to this file." };
  const head = await headObject(input.key);
  if (!head || head.size <= 0 || head.size > EVIDENCE_MAX) {
    return { error: "The file did not arrive. Please try again." + (await discardIssued(input.key, userId)) };
  }
  const title = input.title.trim().slice(0, 200);
  if (!title) return { error: "Give the file a name." + (await discardIssued(input.key, userId)) };
  const { error } = await ldb.rpc("add_promotion_evidence", { p_case: input.caseId, p_section: input.section || null, p_title: title, p_key: input.key, p_type: input.contentType, p_size: head.size });
  if (error) {
    return { error: friendly(error.message) + (await discardIssued(input.key, userId)) };
  }
  return done("File added.");
}

export async function removeEvidence(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org } = await actor();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { data, error } = await ldb.rpc("remove_promotion_evidence", { p_id: id });
  if (error) return { error: friendly(error.message) };
  if (typeof data === "string") await deleteOrQueue(ldb, org.id, data);
  return done("Removed.");
}

// ------------------------------------------------------------ committee and outcome
export async function assignCommittee(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "case_id"));
  const stage = intOrNull(str(f, "stage"));
  const who = intOrNull(str(f, "reviewer_id"));
  if (!id || !stage || !who) return { error: "Choose the stage and the member." };
  const { error } = await ldb.rpc("assign_committee", { p_case: id, p_stage: stage, p_reviewer: who });
  return error ? { error: friendly(error.message) } : done("Member added.");
}

export async function removeMember(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { error } = await ldb.rpc("remove_committee_member", { p_review: id });
  return error ? { error: friendly(error.message) } : done("Member removed.");
}

export async function sendToCommittee(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "case_id"));
  if (!id) return { error: "Not found." };
  const { error } = await ldb.rpc("send_to_committee", { p_case: id });
  return error ? { error: friendly(error.message) } : done("Sent to the committee.");
}

export async function decideReview(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const scores: Record<string, number> = {};
  for (const [k] of f.entries()) {
    const m = /^vscore_([a-z0-9_]+)$/.exec(k);
    const v = m ? numOrNull(str(f, k)) : null;
    if (m && v !== null) scores[m[1]] = v;
  }
  const { error } = await ldb.rpc("decide_promotion_review", { p_review: id, p_decision: str(f, "decision"), p_comment: str(f, "comment") || null, p_scores: scores });
  return error ? { error: friendly(error.message) } : done("Your decision is recorded.");
}

export async function recordOutcome(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "case_id"));
  if (!id) return { error: "Not found." };
  const approve = str(f, "decision") === "approve";
  const eff = str(f, "effective_on");
  if (approve && !isDay(eff)) return { error: "Give the date the promotion takes effect." };
  const { error } = await ldb.rpc("record_promotion_outcome", {
    p_case: id, p_approve: approve, p_effective: approve ? eff : null, p_order_ref: str(f, "order_ref") || null, p_note: str(f, "note") || null,
    p_designation: intOrNull(str(f, "designation_id")), p_pay_level: str(f, "pay_level") || null,
  });
  return error ? { error: friendly(error.message) } : done(approve ? "Promotion approved and written to the service book." : "Recorded.");
}
