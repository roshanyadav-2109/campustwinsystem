"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { friendly } from "@/lib/format";
import { loose } from "@/lib/loose";
import { breakupFromForm, isoDate, money } from "@/lib/offer";
import { deleteOrQueue } from "@/lib/r2-queue";
import { discardIssued, headObject, issuedTo, presignPut, sealKey, storageReady } from "@/lib/r2";
import type { ActionResult } from "@/components/action-form";

// Package D: offers and internships (office side). The database functions decide who may do what (TPO head / coordinator in the
// student's scope; a recruiter of the company for some steps); these checks only give clearer messages. Actions never redirect().
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const int = (f: FormData, k: string) => { const s = str(f, k); return /^\d+$/.test(s) ? Number(s) : null; };
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/office/offers", "layout"); revalidatePath("/office/internships", "layout"); return { ok, go }; };
async function rpc(fn: string, args: Record<string, unknown>, ok: string, go?: string): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc(fn, args);
  return error ? { error: friendly(error.message) } : done(ok, go);
}

async function studentByRoll(roll: string): Promise<{ id: number } | { error: string }> {
  const { db, org } = await getCtx();
  if (!roll) return { error: "Enter the roll number." };
  const { data } = await loose(db).from("student").select("id").eq("org_id", org.id).ilike("roll_number", roll.replace(/[%_\\]/g, "\\$&")).limit(2);
  const rows = (data ?? []) as { id: number }[];
  return rows.length === 1 ? rows[0] : { error: "No student with that roll number in your scope." };
}

// Record an offer. With an application id (from a drive screen) the student, job and company come from it. Without one the office
// picks the student and company; if the student applied to exactly one open job of that company, the offer is tied to that application.
export async function recordOffer(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isStaff, readOnly } = await getCtx();
  if (!isStaff) return { error: "Only the placement office can record offers." };
  if (readOnly) return { error: "The plan has ended; records can be read, not changed." };
  const l = loose(db);
  const ctc = money(str(f, "ctc"));
  if (Number.isNaN(ctc)) return { error: "CTC: enter an amount." };
  const { breakup, error: be } = breakupFromForm(f);
  if (be) return { error: be };
  const kind = ["offer", "ppo", "internship"].includes(str(f, "kind")) ? str(f, "kind") : "offer";
  const company = int(f, "company");
  let app = int(f, "application"), student: number | null = null;
  if (!app) {
    const st = await studentByRoll(str(f, "roll"));
    if ("error" in st) return { error: st.error };
    student = st.id;
    if (!company) return { error: "Choose the company." };
    const { data: apps } = await l.from("application").select("id, status, job:job!inner(company_id)").eq("org_id", org.id).eq("student_id", student)
      .eq("job.company_id", company).in("status", ["registered", "shortlisted"]).limit(2);
    if ((apps ?? []).length === 1) app = (apps as { id: number }[])[0].id;
  }
  const { data, error } = await l.rpc("record_offer", {
    p_org: org.id, p_application: app, p_student: app ? null : student, p_company: app ? null : company, p_kind: kind, p_title: str(f, "title") || null,
    p_ctc: ctc, p_breakup: breakup, p_location: str(f, "location") || null, p_joining: isoDate(str(f, "joining")), p_offered_on: isoDate(str(f, "offered_on")),
    p_accept_by: isoDate(str(f, "accept_by")), p_note: str(f, "note") || null,
  });
  return error ? { error: friendly(error.message) } : done("Offer recorded. The student sees it under My offers.", `/office/offers/${data}`);
}

export async function updateOffer(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctc = money(str(f, "ctc"));
  if (Number.isNaN(ctc)) return { error: "CTC: enter an amount." };
  const { breakup, error: be } = breakupFromForm(f);
  if (be) return { error: be };
  return rpc("update_offer", { p_offer: int(f, "id"), p_title: str(f, "title") || null, p_ctc: ctc, p_breakup: breakup, p_location: str(f, "location") || null,
    p_joining: isoDate(str(f, "joining")), p_accept_by: isoDate(str(f, "accept_by")), p_note: str(f, "note") || null }, "Offer updated.");
}

export async function decideForStudent(_: ActionResult, f: FormData): Promise<ActionResult> {
  const d = str(f, "decision");
  if (d !== "accept" && d !== "decline") return { error: "Choose accept or decline." };
  const accept = d === "accept";
  return rpc("decide_offer", { p_offer: int(f, "id"), p_accept: accept, p_device: "Recorded by the placement office", p_on_behalf_reason: str(f, "reason") },
    accept ? "Accepted on the student's behalf." : "Declined on the student's behalf.");
}

export async function setOfferStatus(_: ActionResult, f: FormData): Promise<ActionResult> {
  const st = str(f, "status");
  if (!["revoked", "joined", "reneged"].includes(st)) return { error: "Choose what happened." };
  return rpc("offer_set_status", { p_offer: int(f, "id"), p_status: st, p_reason: str(f, "reason") || null, p_joined_on: isoDate(str(f, "joined_on")) },
    st === "joined" ? "Marked as joined." : st === "revoked" ? "Offer revoked." : "Marked as not joined.");
}

export async function verifyOffer(_: ActionResult, f: FormData): Promise<ActionResult> {
  return rpc("offer_verify", { p_offer: int(f, "id"), p_verified: str(f, "verified") === "1" }, str(f, "verified") === "1" ? "Marked as verified." : "Verification removed.");
}

// ------------------------------------------------------------ letters (offer letter, internship completion letter): private R2
const LETTER_TYPES = ["application/pdf"];
const LETTER_MAX = 5 * 1024 * 1024;
type LetterKind = "offer" | "internship";

// Step 1: a short-lived upload link, after the database confirms the person may change this row.
export async function letterUploadUrl(kind: LetterKind, id: number, contentType: string, size: number): Promise<{ key?: string; url?: string; error?: string }> {
  if (!storageReady()) return { error: "File storage is not set up yet." };
  const { db, org, userId, readOnly, isStaff, isRecruiter } = await getCtx();
  if (!isStaff && !isRecruiter) return { error: "Only the placement office or the company can add a letter." };
  if (readOnly) return { error: "The plan has ended; files cannot be added." };
  if (!LETTER_TYPES.includes(contentType) || !(size > 0 && size <= LETTER_MAX)) return { error: "Letters must be a PDF up to 5 MB." };
  if (!Number.isInteger(id) || id <= 0 || (kind !== "offer" && kind !== "internship")) return { error: "Bad request." };
  const { data } = await loose(db).from(kind === "offer" ? "offer" : "internship").select("id").eq("org_id", org.id).eq("id", id).maybeSingle();
  if (!data) return { error: "Not found." };
  const key = await sealKey(`placement/${org.id}/${kind}/${id}/${crypto.randomUUID()}.pdf`, userId);
  return { key, url: await presignPut(key, contentType, size) };
}

// Step 2: keep the file only if it is this person's fresh key, a PDF within the limit, and the database accepts it; the old file goes.
export async function saveLetter(kind: LetterKind, id: number, key: string, name: string): Promise<ActionResult> {
  const { db, org, userId } = await getCtx();
  if (!key.startsWith(`placement/${org.id}/${kind}/${id}/`) || !(await issuedTo(key, userId))) return { error: "This upload is not valid. Try again." };
  const head = await headObject(key);
  if (!head || head.size <= 0 || head.size > LETTER_MAX || head.contentType.split(";")[0].trim() !== "application/pdf") {
    return { error: "The file is not a PDF or is too large." + (await discardIssued(key, userId)) };
  }
  const l = loose(db);
  const { data: old, error } = kind === "offer"
    ? await l.rpc("set_offer_letter", { p_offer: id, p_key: key, p_name: name.slice(0, 200) || "Offer letter.pdf" })
    : await l.rpc("set_internship_letter", { p_internship: id, p_key: key });
  if (error) return { error: friendly(error.message) + (await discardIssued(key, userId)) };
  if (typeof old === "string" && old) await deleteOrQueue(db, org.id, old);
  return done("Letter saved.");
}

// ------------------------------------------------------------ internships
export async function saveInternship(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = int(f, "id");
  let student: number | null = null;
  if (!id) {
    const st = await studentByRoll(str(f, "roll"));
    if ("error" in st) return { error: st.error };
    student = st.id;
  }
  const stipend = money(str(f, "stipend"));
  if (Number.isNaN(stipend)) return { error: "Stipend: enter an amount." };
  if (!str(f, "title")) return { error: "Give the role or title." };
  const { data, error } = await loose(db).rpc("save_internship", { p_org: org.id, p_id: id, p_student: student, p_company: int(f, "company"), p_title: str(f, "title"),
    p_stipend: stipend, p_start: isoDate(str(f, "start")), p_end: isoDate(str(f, "end")), p_mentor: str(f, "mentor") || null });
  return error ? { error: friendly(error.message) } : done("Internship saved.", id ? undefined : `/office/internships/${data}`);
}

export async function internshipStatus(_: ActionResult, f: FormData): Promise<ActionResult> {
  return rpc("internship_set_status", { p_internship: int(f, "id"), p_status: str(f, "status"), p_reason: str(f, "reason") || null }, "Status changed.");
}

export async function internshipFeedback(_: ActionResult, f: FormData): Promise<ActionResult> {
  const fb: Record<string, unknown> = {};
  for (const k of ["technical", "communication", "teamwork", "punctuality", "overall"]) {
    const v = int(f, k);
    if (v !== null) { if (v < 1 || v > 5) return { error: "Ratings are 1 to 5." }; fb[k] = v; }
  }
  for (const k of ["strengths", "improve"]) { const v = str(f, k); if (v) fb[k] = v.slice(0, 2000); }
  if (str(f, "would_hire")) fb.would_hire = str(f, "would_hire") === "yes";
  if (!Object.keys(fb).length) return { error: "Add at least one rating or comment." };
  return rpc("internship_feedback", { p_internship: int(f, "id"), p_feedback: fb }, "Feedback saved.");
}

export async function convertPpo(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const ctc = money(str(f, "ctc"));
  if (ctc === null || Number.isNaN(ctc)) return { error: "Enter the annual CTC of the pre-placement offer." };
  const { breakup, error: be } = breakupFromForm(f);
  if (be) return { error: be };
  const { data, error } = await loose(db).rpc("convert_ppo", { p_internship: int(f, "id"), p_title: str(f, "title") || null, p_ctc: ctc, p_breakup: breakup,
    p_location: str(f, "location") || null, p_joining: isoDate(str(f, "joining")), p_accept_by: isoDate(str(f, "accept_by")) });
  return error ? { error: friendly(error.message) } : done("Pre-placement offer recorded. The student sees it under My offers.", `/office/offers/${data}`);
}
