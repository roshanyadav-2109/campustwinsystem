"use server";
import { revalidatePath } from "next/cache";
import { actor, done, intOrNull, isDay, numOrNull, str } from "@/lib/act";
import { friendly } from "@/lib/format";
import { deleteOrQueue, noteUpload, sweepOrg } from "@/lib/r2-queue";
import { discardIssued, headObject, issuedTo, presignPut, sealKey, storageReady } from "@/lib/r2";
import { RESUME_MAX, RESUME_TYPES, resumeKey } from "@/lib/recruit";
import { cancelMeeting, createMeeting, moveMeeting } from "@/lib/meeting-server";
import type { ActionResult } from "@/components/action-form";

// ------------------------------------------------------------ requisitions
export async function raiseRequisition(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org } = await actor();
  const title = str(f, "title");
  if (!title) return { error: "Give the post a title." };
  const needed = str(f, "needed_by");
  if (needed && !isDay(needed)) return { error: "Check the date." };
  const { error } = await ldb.rpc("raise_requisition", {
    p_org: org.id, p_title: title, p_department: intOrNull(str(f, "department_id")), p_designation: intOrNull(str(f, "designation_id")),
    p_location: intOrNull(str(f, "location_id")), p_positions: intOrNull(str(f, "positions")) ?? 1, p_type: str(f, "employment_type") || "permanent",
    p_category: str(f, "staff_category") || null, p_justification: str(f, "justification") || null, p_needed_by: needed || null,
  });
  return error ? { error: friendly(error.message) } : done("Requisition sent for approval.");
}

export async function decideRequisition(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const approve = str(f, "decision") === "approve";
  const { error } = await ldb.rpc("decide_requisition", { p_id: id, p_approve: approve, p_note: str(f, "note") || null });
  return error ? { error: friendly(error.message) } : done(approve ? "Approved." : "Declined.");
}

export async function cancelRequisition(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { error } = await ldb.rpc("cancel_requisition", { p_id: id });
  return error ? { error: friendly(error.message) } : done("Cancelled.");
}

// ------------------------------------------------------------ openings
export async function saveOpening(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org, isHr } = await actor();
  if (!isHr) return { error: "Only HR can manage openings." };
  const id = intOrNull(str(f, "id"));
  const title = str(f, "title");
  if (!title) return { error: "Give the post a title." };
  const closes = str(f, "closes_on");
  if (closes && !isDay(closes)) return { error: "Check the closing date." };
  const row = {
    title, requisition_id: intOrNull(str(f, "requisition_id")), department_id: intOrNull(str(f, "department_id")),
    designation_id: intOrNull(str(f, "designation_id")), location_id: intOrNull(str(f, "location_id")),
    employment_type: str(f, "employment_type") || "permanent", staff_category: str(f, "staff_category") || null, post_type: str(f, "post_type") || null,
    description: str(f, "description") || null, requirements: str(f, "requirements") || null, positions: intOrNull(str(f, "positions")) ?? 1,
    closes_on: closes || null, is_public: f.get("is_public") === "on",
  };
  if (id) {
    const { error } = await ldb.from("opening").update(row).eq("org_id", org.id).eq("id", id);
    return error ? { error: friendly(error.message) } : done("Saved.");
  }
  const { data, error } = await ldb.from("opening").insert({ org_id: org.id, ...row }).select("id").single();
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { go: `/recruitment/openings/${data.id}` };
}

export async function setOpeningStatus(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org, isHr } = await actor();
  if (!isHr) return { error: "Only HR can manage openings." };
  const id = intOrNull(str(f, "id"));
  const status = str(f, "status");
  if (!id || !["draft", "open", "closed"].includes(status)) return { error: "Not found." };
  const { error } = await ldb.from("opening").update({ status }).eq("org_id", org.id).eq("id", id);
  return error ? { error: friendly(error.message) } : done(status === "open" ? "The post is now live." : status === "closed" ? "The post is closed." : "Saved.");
}

// ------------------------------------------------------------ candidates
export async function addCandidate(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, isHr } = await actor();
  if (!isHr) return { error: "Only HR can add candidates." };
  const opening = intOrNull(str(f, "opening_id"));
  if (!opening) return { error: "Opening not found." };
  if (!str(f, "name") || !str(f, "email")) return { error: "Give the name and email." };
  if (f.get("consent") !== "on") return { error: "Confirm the candidate agreed to HR keeping these details." };
  const { data, error } = await ldb.rpc("add_applicant", {
    p_opening: opening, p_name: str(f, "name"), p_email: str(f, "email"), p_phone: str(f, "phone") || null, p_employer: str(f, "employer") || null,
    p_exp: numOrNull(str(f, "experience")), p_qual: str(f, "qualification") || null, p_source: str(f, "source") || "other", p_cover: str(f, "cover") || null,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { go: `/recruitment/applications/${data}` };
}

export async function moveApplication(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, isHr } = await actor();
  if (!isHr) return { error: "Only HR can move candidates." };
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { error } = await ldb.rpc("move_application", { p_app: id, p_stage: str(f, "stage"), p_reason: str(f, "reason") || null });
  return error ? { error: friendly(error.message) } : done("Moved.");
}

// ------------------------------------------------------------ resume (HR adds one by hand)
export async function prepareResume(applicationId: number, contentType: string, size: number): Promise<{ error: string } | { url: string; key: string }> {
  const { ldb, org, isHr, userId } = await actor();
  if (!isHr) return { error: "Only HR can add a resume." };
  if (!storageReady()) return { error: "File storage is not set up yet." };
  if (!RESUME_TYPES.includes(contentType)) return { error: "Upload a PDF or Word file." };
  if (!Number.isFinite(size) || size <= 0 || size > RESUME_MAX) return { error: "A resume can be up to 3 MB." };
  const key = await sealKey(resumeKey(org.id, contentType), userId);
  void applicationId;
  await noteUpload(ldb, org.id, key);
  return { key, url: await presignPut(key, contentType, size) };
}

export async function finishResume(input: { applicationId: number; key: string; contentType: string }): Promise<ActionResult> {
  const { ldb, org, isHr, userId } = await actor();
  if (!isHr) return { error: "Only HR can add a resume." };
  // Only a key this person was just issued by prepareResume is accepted; nothing else is touched.
  if (typeof input.key !== "string" || !input.key.startsWith(`hr/${org.id}/recruit/`) || !(await issuedTo(input.key, userId))) return { error: "That file does not belong here." };
  const head = await headObject(input.key);
  if (!head || head.size <= 0 || head.size > RESUME_MAX) {
    return { error: "The file did not arrive. Please try again." + (await discardIssued(input.key, userId)) };
  }
  const { data: old, error } = await ldb.rpc("set_resume", { p_application: input.applicationId, p_key: input.key, p_type: input.contentType, p_size: head.size });
  if (error) {
    return { error: friendly(error.message) + (await discardIssued(input.key, userId)) };
  }
  if (typeof old === "string" && old !== input.key) await deleteOrQueue(ldb, org.id, old);
  return done("Resume added.");
}

// ------------------------------------------------------------ interviews
export async function scheduleInterview(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, isHr } = await actor();
  if (!isHr) return { error: "Only HR can schedule interviews." };
  const app = intOrNull(str(f, "application_id"));
  const when = str(f, "when");
  if (!app) return { error: "Not found." };
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(when)) return { error: "Choose the date and time." };
  const panel = f.getAll("panel").map((v) => intOrNull(String(v))).filter((v): v is number => v !== null);
  if (!panel.length) return { error: "Choose at least one panel member." };
  const meet = str(f, "meet");
  if (meet && !["google", "teams", "own"].includes(meet)) return { error: "Choose how the video link is made." };
  const { data: id, error } = await ldb.rpc("schedule_interview", {
    p_app: app, p_kind: str(f, "kind") || "interview", p_round: str(f, "round") || null, p_at: `${when}:00+05:30`,
    p_minutes: intOrNull(str(f, "minutes")) ?? 30, p_mode: str(f, "mode") || "in_person", p_venue: str(f, "venue") || null, p_panel: panel,
    p_meet: meet || null, p_url: str(f, "meet_url") || null, p_invite: f.get("invite") === "on",
  });
  if (error) return { error: friendly(error.message) };
  if (meet === "google" || meet === "teams") {
    const warn = await createMeeting(ldb, Number(id));
    if (warn) return done(`Interview scheduled, but the video link could not be made: ${warn}`);
    return done("Interview scheduled with a video link.");
  }
  return done("Interview scheduled.");
}

export async function rescheduleInterview(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, isHr } = await actor();
  if (!isHr) return { error: "Only HR can move interviews." };
  const id = intOrNull(str(f, "id"));
  const when = str(f, "when");
  if (!id) return { error: "Not found." };
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(when)) return { error: "Choose the new date and time." };
  const { error } = await ldb.rpc("reschedule_interview", { p_id: id, p_at: `${when}:00+05:30`, p_minutes: intOrNull(str(f, "minutes")) });
  if (error) return { error: friendly(error.message) };
  const warn = await moveMeeting(ldb, id);
  return done(warn ? `Interview moved, but the calendar was not updated: ${warn}` : "Interview moved.");
}

export async function cancelInterview(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { error } = await ldb.rpc("cancel_interview", { p_id: id });
  if (error) return { error: friendly(error.message) };
  const warn = await cancelMeeting(ldb, id);
  return done(warn ? `Interview cancelled, but the calendar event was not removed: ${warn}` : "Interview cancelled.");
}

export async function submitFeedback(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "interview_id"));
  const score = numOrNull(str(f, "score"));
  if (!id) return { error: "Not found." };
  if (score === null) return { error: "Give a score from 0 to 10." };
  const { error } = await ldb.rpc("submit_feedback", { p_interview: id, p_score: score, p_recommendation: str(f, "recommendation"), p_comments: str(f, "comments") || null });
  return error ? { error: friendly(error.message) } : done("Feedback saved.");
}

// ------------------------------------------------------------ offers and hiring
export async function issueOffer(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, isHr } = await actor();
  if (!isHr) return { error: "Only HR can make offers." };
  const app = intOrNull(str(f, "application_id"));
  const template = intOrNull(str(f, "template_id"));
  const joining = str(f, "joining_on");
  const valid = str(f, "valid_till");
  if (!app || !template) return { error: "Choose an offer letter." };
  if (!isDay(joining)) return { error: "Choose the joining date." };
  if (valid && !isDay(valid)) return { error: "Check the last date to accept." };
  const extras: Record<string, string> = {};
  for (const [k, v] of f.entries()) if (k.startsWith("x_") && typeof v === "string" && v.trim()) extras[k.slice(2)] = v.trim().slice(0, 500);
  const { data, error } = await ldb.rpc("issue_offer", {
    p_app: app, p_template: template, p_joining: joining, p_ctc: str(f, "ctc") || null, p_valid_till: valid || null,
    p_designation: intOrNull(str(f, "designation_id")), p_department: intOrNull(str(f, "department_id")), p_location: intOrNull(str(f, "location_id")),
    p_type: str(f, "employment_type") || "permanent", p_category: str(f, "staff_category") || null, p_post_type: str(f, "post_type") || null, p_extras: extras,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { go: `/print/offer/${data}` };
}

export async function decideOffer(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { error } = await ldb.rpc("decide_offer", { p_offer: id, p_decision: str(f, "decision") });
  return error ? { error: friendly(error.message) } : done("Saved.");
}

export async function hireCandidate(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const offer = intOrNull(str(f, "offer_id"));
  if (!offer) return { error: "Not found." };
  if (!str(f, "code")) return { error: "Give the employee number." };
  const { data, error } = await ldb.rpc("hire_candidate", {
    p_offer: offer, p_code: str(f, "code"), p_manager: intOrNull(str(f, "manager_id")), p_onboarding: intOrNull(str(f, "onboarding_id")),
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { go: `/employees/${data}?added=1` };
}

// ------------------------------------------------------------ settings, clean-up
export async function saveRecruitSettings(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org, isHr } = await actor();
  if (!isHr) return { error: "Only HR can change these settings." };
  const months = intOrNull(str(f, "retention_months"));
  if (!months || months < 1 || months > 120) return { error: "Keep rejected candidates for 1 to 120 months." };
  const consent = str(f, "consent_text");
  if (consent.length < 10) return { error: "Write the consent wording the candidate agrees to." };
  const { error } = await ldb.from("recruit_settings").upsert({
    org_id: org.id, retention_months: months, consent_text: consent, intro_text: str(f, "intro_text") || null,
    careers_enabled: f.get("careers_enabled") === "on", require_requisition: f.get("require_requisition") === "on", updated_at: new Date().toISOString(),
  });
  return error ? { error: friendly(error.message) } : done("Saved.");
}

export async function seedRecruitDefaults(): Promise<ActionResult> {
  const { ldb, org } = await actor();
  const { data, error } = await ldb.rpc("seed_recruit_defaults", { p_org: org.id });
  if (error) return { error: friendly(error.message) };
  return done(data ? "Standard templates added." : "The standard templates are already there.");
}

// Removes candidates past the retention period now (the nightly job does the same), then the files.
export async function purgeNow(): Promise<ActionResult> {
  const { ldb, org } = await actor();
  const { data, error } = await ldb.rpc("purge_now", { p_org: org.id });
  if (error) return { error: friendly(error.message) };
  await drainFiles();
  return done(data ? `Removed ${data} expired candidate records.` : "Nothing is past the retention period.");
}

export async function eraseApplicant(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { error } = await ldb.rpc("erase_applicant", { p_applicant: id });
  if (error) return { error: friendly(error.message) };
  await drainFiles();
  revalidatePath("/", "layout");
  return { go: "/recruitment" };
}

// Deletes, from private storage, the files of rows the database has already removed.
export async function drainFiles(): Promise<number> {
  const { ldb, org, isHr } = await actor();
  if (!isHr) return 0;
  return sweepOrg(ldb, org.id);
}
