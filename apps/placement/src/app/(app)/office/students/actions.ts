"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { checkUpload, discardIssued } from "@/lib/r2";
import { deleteOrQueue } from "@/lib/r2-queue";
import type { ActionResult } from "@/components/action-form";

type Prev = ActionResult;
const FIELDS = ["roll_number", "full_name", "email", "phone", "dob", "gender", "campus", "department", "programme", "branch", "batch_year",
  "tenth_pct", "twelfth_pct", "diploma_pct", "ug_pct", "cgpa", "active_backlogs", "history_backlogs", "gap_months"];
const done = (id?: number) => { revalidatePath("/office/students", "layout"); if (id) revalidatePath(`/office/students/${id}`); };

// Add (no id) or edit a student. Only fields present in the form are sent.
export async function saveStudent(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = Number(f.get("id")) || null;
  const data: Record<string, string> = {};
  for (const k of FIELDS) if (f.has(k)) data[k] = String(f.get(k) ?? "").trim();
  const { data: sid, error } = await loose(db).rpc("save_student", { p_org: org.id, p_id: id, p_data: data });
  if (error) return { error: friendly(error.message) };
  done(sid);
  return id ? { ok: "Saved." } : { ok: "Student added.", go: `/office/students/${sid}` };
}

// Terms posted as term.<n>.label / .sgpa / .credits / .backlogs for n = 1..14 (blank rows dropped).
export async function saveTerms(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = Number(f.get("id"));
  const terms: Record<string, string | number>[] = [];
  for (let n = 1; n <= 14; n++) {
    const sg = String(f.get(`term.${n}.sgpa`) ?? "").trim(), cr = String(f.get(`term.${n}.credits`) ?? "").trim();
    const bl = String(f.get(`term.${n}.backlogs`) ?? "").trim(), lb = String(f.get(`term.${n}.label`) ?? "").trim();
    if (sg || cr || bl || lb) terms.push({ term: n, label: lb, sgpa: sg, credits: cr, backlogs: bl });
  }
  const { error } = await loose(db).rpc("save_terms", { p_org: org.id, p_student: id, p_terms: terms });
  if (error) return { error: friendly(error.message) };
  done(id);
  return { ok: "Terms saved." };
}

export async function setStatus(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = Number(f.get("id"));
  const { error } = await loose(db).rpc("set_student_status", { p_org: org.id, p_student: id, p_status: String(f.get("status")), p_reason: String(f.get("reason") ?? "") });
  if (error) return { error: friendly(error.message) };
  done(id);
  return { ok: "Status changed." };
}

export async function deleteStudent(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  if (String(f.get("confirm") ?? "").trim().toLowerCase() !== "remove") return { error: "Type remove to confirm." };
  const { data, error } = await loose(db).rpc("delete_student", { p_org: org.id, p_student: Number(f.get("id")) });
  if (error) return { error: friendly(error.message) };
  await Promise.all(((data ?? []) as string[]).map((k) => deleteOrQueue(db, org.id, k)));
  done();
  return { ok: "Student removed.", go: "/office/students" };
}

export async function revealContact(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("reveal_student_contact", { p_org: org.id, p_student: Number(f.get("id")) });
  if (error || !data) return { error: error ? friendly(error.message) : "Not allowed." };
  return { ok: `Email: ${data.email ?? "none"} · Phone: ${data.phone ?? "none"} · Date of birth: ${data.dob ?? "none"}` };
}

export async function reviewDocument(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("review_credential", {
    p_org: org.id, p_credential: Number(f.get("id")), p_decision: String(f.get("decision")), p_reason: String(f.get("reason") ?? "") || null,
  });
  if (error) return { error: friendly(error.message) };
  done(Number(f.get("student")) || undefined);
  return { ok: f.get("decision") === "verified" ? "Document verified." : "Document declined." };
}

export async function deleteDocumentOffice(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("delete_credential", { p_org: org.id, p_credential: Number(f.get("id")) });
  if (error) return { error: friendly(error.message) };
  await deleteOrQueue(db, org.id, data as string | null);
  done(Number(f.get("student")) || undefined);
  return { ok: "Document removed." };
}

export async function decideChange(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const approve = f.get("decision") === "approve";
  const { error } = await loose(db).rpc("decide_change", { p_org: org.id, p_request: Number(f.get("id")), p_approve: approve, p_note: String(f.get("note") ?? "") || null });
  if (error) return { error: friendly(error.message) };
  done(Number(f.get("student")) || undefined);
  return { ok: approve ? "Change approved and written to the record." : "Request declined." };
}

export async function reviewResume(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const approve = f.get("decision") === "approve";
  const { error } = await loose(db).rpc("review_resume", {
    p_org: org.id, p_kind: String(f.get("kind")), p_id: Number(f.get("id")), p_approve: approve, p_note: String(f.get("note") ?? "") || null,
  });
  if (error) return { error: friendly(error.message) };
  done(Number(f.get("student")) || undefined);
  return { ok: approve ? "Resume approved." : "Changes asked." };
}

export async function issueCodes(_: Prev, f: FormData): Promise<ActionResult & { codes?: { student_id: number; roll_number: string; full_name: string; email: string; code: string }[] }> {
  const { db, org } = await getCtx();
  const ids = f.getAll("student").map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 500);
  if (!ids.length) return { error: "Choose students first." };
  const { data, error } = await loose(db).rpc("issue_claim_codes", { p_org: org.id, p_students: ids });
  if (error) return { error: friendly(error.message) };
  const codes = (data ?? []) as { student_id: number; roll_number: string; full_name: string; email: string; code: string }[];
  if (!codes.length) return { error: "No codes made: the students chosen are already linked, have no email, or are outside your scope." };
  return { ok: `${codes.length} code${codes.length === 1 ? "" : "s"} made. Copy them now; they are not shown again.`, codes };
}

export async function unlinkStudent(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = Number(f.get("id"));
  const { error } = await loose(db).rpc("unlink_student", { p_org: org.id, p_student: id, p_reason: String(f.get("reason") ?? "") });
  if (error) return { error: friendly(error.message) };
  done(id);
  return { ok: "Login unlinked." };
}

const DOC_TYPES = ["application/pdf", "image/jpeg", "image/png"];
// Office adds a document for a student (verified at once).
export async function saveDocumentOffice(key: string, _mime: string, _size: number, extra: Record<string, string>): Promise<ActionResult> {
  const { db, org, userId } = await getCtx();
  const student = Number(extra.student);
  const chk = await checkUpload(key, "cred", org.id, student, userId, DOC_TYPES, 5 * 1024 * 1024);
  if (!chk.ok) return { error: chk.error };
  const { error } = await loose(db).rpc("add_credential", {
    p_org: org.id, p_student: student, p_kind: extra.kind || "other", p_title: (extra.title || "Document").slice(0, 120),
    p_issuer: null, p_issued_on: null, p_key: key, p_mime: chk.type, p_bytes: chk.size,
  });
  if (error) return { error: friendly(error.message) + (await discardIssued(key, userId)) };
  done(student);
  return { ok: "Document added." };
}

export async function saveStudentSettings(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("save_student_settings", {
    p_org: org.id, p_require_resume_approval: f.get("require_resume_approval") === "on", p_allow_photo: f.get("allow_photo") === "on",
    p_students_upload: f.get("students_upload_documents") === "on",
  });
  if (error) return { error: friendly(error.message) };
  done();
  return { ok: "Settings saved." };
}
