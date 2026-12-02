"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";
import { getAdmissionYear } from "@/lib/data/admissions";
import { untyped } from "@/lib/data/schedule";
import { EMAIL_RE, LIMITS, cleanPhone, isIsoDate, isSource, isStatus, todayIso } from "@/components/admissions/shared";

export type Result = { ok: true } | { ok: false; error: string };

const TAB = "/dashboard/admissions";
const OFFICE_ONLY = "Only the school office can change admission enquiries.";
const FAILED = "This could not be saved. Please try again.";

const text = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");
const multiline = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const posInt = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);

// Only the office enters and updates enquiries; the principal reads.
async function officeSession() {
  const session = await getSession();
  if (!session?.staffId || session.staffRole !== "office") return null;
  return session;
}

// An optional date field: "" -> null, otherwise it must be a real date.
function optDate(v: unknown): { ok: true; value: string | null } | { ok: false } {
  const s = text(v);
  if (!s) return { ok: true, value: null };
  return isIsoDate(s) ? { ok: true, value: s } : { ok: false };
}

// Is this staff member someone an enquiry can be assigned to (office or principal)?
async function assignable(staffId: number): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.from("staff").select("id, role").eq("id", staffId).maybeSingle();
  return !!data && (data.role === "office" || data.role === "principal");
}

export type EnquiryInput = {
  childName: string;
  dateOfBirth: string;
  classId: number | null;
  guardianName: string;
  phone: string;
  email: string;
  address: string;
  previousSchool: string;
  message: string;
  source: string;
  assignedTo: number | null;
  nextFollowUp: string;
};

export async function createEnquiry(input: EnquiryInput): Promise<Result> {
  const session = await officeSession();
  if (!session) return { ok: false, error: OFFICE_ONLY };
  const year = await getAdmissionYear();
  if (!year) return { ok: false, error: "No school year is set up yet." };

  const childName = text(input?.childName);
  const guardianName = text(input?.guardianName);
  const email = text(input?.email).toLowerCase();
  const address = text(input?.address);
  const previousSchool = text(input?.previousSchool);
  const message = multiline(input?.message);
  const classId = posInt(input?.classId);
  const assignedTo = input?.assignedTo == null ? null : posInt(input.assignedTo);

  if (!childName) return { ok: false, error: "Enter the child's name." };
  if (childName.length > LIMITS.name) return { ok: false, error: `The child's name can be at most ${LIMITS.name} characters.` };
  if (!classId) return { ok: false, error: "Choose the class sought." };
  if (!guardianName) return { ok: false, error: "Enter the parent or guardian's name." };
  if (guardianName.length > LIMITS.name) return { ok: false, error: `The parent's name can be at most ${LIMITS.name} characters.` };
  const phone = cleanPhone(typeof input?.phone === "string" ? input.phone : "");
  if (!phone) return { ok: false, error: "Enter a phone number with 8 to 15 digits." };
  if (email && (email.length > LIMITS.email || !EMAIL_RE.test(email))) return { ok: false, error: "Enter a valid email address, or leave it empty." };
  if (address.length > LIMITS.address) return { ok: false, error: `The address can be at most ${LIMITS.address} characters.` };
  if (previousSchool.length > LIMITS.school) return { ok: false, error: `The previous school can be at most ${LIMITS.school} characters.` };
  if (message.length > LIMITS.message) return { ok: false, error: `The note can be at most ${LIMITS.message} characters.` };
  if (!isSource(input?.source)) return { ok: false, error: "Choose how the enquiry came in." };

  const dob = optDate(input?.dateOfBirth);
  if (!dob.ok || (dob.value && dob.value > todayIso())) return { ok: false, error: "Enter a valid date of birth." };
  const followUp = optDate(input?.nextFollowUp);
  if (!followUp.ok) return { ok: false, error: "Enter a valid follow-up date." };
  if (input?.assignedTo != null && !assignedTo) return { ok: false, error: "Choose a staff member from the list." };

  const supabase = await createClient();
  const { data: cls } = await supabase.from("class").select("id").eq("id", classId).maybeSingle();
  if (!cls) return { ok: false, error: "Choose a class from the list." };
  if (assignedTo && !(await assignable(assignedTo))) return { ok: false, error: "Choose a staff member from the list." };

  const db = await untyped();
  const { error } = await db.from("admission_enquiry").insert({
    child_name: childName,
    date_of_birth: dob.value,
    class_id: classId,
    guardian_name: guardianName,
    phone,
    email: email || null,
    address: address || null,
    previous_school: previousSchool || null,
    message: message || null,
    source: input.source,
    status: "new",
    assigned_to: assignedTo,
    next_follow_up: followUp.value,
    academic_year_id: year.id,
    created_by: session.staffId,
  });
  if (error) return { ok: false, error: FAILED };
  revalidatePath(TAB);
  return { ok: true };
}

// Status, who looks after it, and the next follow-up date.
export async function updateEnquiry(
  id: number,
  input: { status: string; assignedTo: number | null; nextFollowUp: string },
): Promise<Result> {
  const session = await officeSession();
  if (!session) return { ok: false, error: OFFICE_ONLY };
  const enquiryId = posInt(id);
  if (!enquiryId) return { ok: false, error: "That enquiry was not found." };
  if (!isStatus(input?.status)) return { ok: false, error: "Choose a status from the list." };
  if (["offered", "accepted", "waitlisted", "declined"].includes(input.status)) {
    const { data: cur } = await (await untyped()).from("admission_enquiry").select("status").eq("id", id).maybeSingle();
    if ((cur as { status?: string } | null)?.status !== input.status) return { ok: false, error: "Use Offer and waiting list to offer a seat or change an offer." };
  }
  const assignedTo = input?.assignedTo == null ? null : posInt(input.assignedTo);
  if (input?.assignedTo != null && !assignedTo) return { ok: false, error: "Choose a staff member from the list." };
  const followUp = optDate(input?.nextFollowUp);
  if (!followUp.ok) return { ok: false, error: "Enter a valid follow-up date." };
  if (assignedTo && !(await assignable(assignedTo))) return { ok: false, error: "Choose a staff member from the list." };

  const db = await untyped();
  const { data, error } = await db
    .from("admission_enquiry")
    .update({ status: input.status, assigned_to: assignedTo, next_follow_up: followUp.value })
    .eq("id", enquiryId)
    .select("id");
  if (error) return { ok: false, error: FAILED };
  if (!data?.length) return { ok: false, error: "That enquiry was not found." };
  revalidatePath(TAB);
  return { ok: true };
}

// A note on a call or visit. A next follow-up date given here also becomes the
// enquiry's follow-up date.
export async function addFollowup(id: number, input: { note: string; nextFollowUp: string }): Promise<Result> {
  const session = await officeSession();
  if (!session?.staffId) return { ok: false, error: OFFICE_ONLY };
  const enquiryId = posInt(id);
  if (!enquiryId) return { ok: false, error: "That enquiry was not found." };
  const note = multiline(input?.note);
  if (!note) return { ok: false, error: "Write a short note first." };
  if (note.length > LIMITS.note) return { ok: false, error: `The note can be at most ${LIMITS.note} characters.` };
  const followUp = optDate(input?.nextFollowUp);
  if (!followUp.ok) return { ok: false, error: "Enter a valid follow-up date." };

  const db = await untyped();
  const { data: enquiry } = await db.from("admission_enquiry").select("id").eq("id", enquiryId).maybeSingle();
  if (!enquiry) return { ok: false, error: "That enquiry was not found." };

  const { error } = await db.from("admission_followup").insert({
    enquiry_id: enquiryId,
    note,
    by_staff: session.staffId,
    next_follow_up: followUp.value,
  });
  if (error) return { ok: false, error: FAILED };

  if (followUp.value) {
    const { error: upErr } = await db.from("admission_enquiry").update({ next_follow_up: followUp.value }).eq("id", enquiryId);
    if (upErr) {
      revalidatePath(TAB);
      return { ok: false, error: "The note was saved, but the follow-up date could not be updated. Set it under Status and follow-up." };
    }
  }
  revalidatePath(TAB);
  return { ok: true };
}

// --- Admit: turn an enquiry into a student -----------------------------------

export type AdmitOptions =
  | { ok: true; sections: { id: number; name: string }[]; suggestedAdmissionNo: string }
  | { ok: false; error: string };

// The next admission number in the school's own pattern: the most common
// "letters + digits" shape, with the highest number + 1 and the same width.
function nextAdmissionNo(existing: string[]): string {
  const shapes = new Map<string, { count: number; max: number; width: number }>();
  for (const a of existing) {
    const m = a.trim().match(/^(.*?)(\d+)$/);
    if (!m) continue;
    const key = `${m[1]}|${m[2].length}`;
    const cur = shapes.get(key) ?? { count: 0, max: 0, width: m[2].length };
    cur.count += 1;
    cur.max = Math.max(cur.max, Number(m[2]));
    shapes.set(key, cur);
  }
  if (!shapes.size) return "";
  const [key, best] = [...shapes.entries()].sort((a, b) => b[1].count - a[1].count)[0];
  const prefix = key.split("|")[0];
  return prefix + String(best.max + 1).padStart(best.width, "0");
}

export async function getAdmitOptions(enquiryId: number): Promise<AdmitOptions> {
  const session = await officeSession();
  if (!session) return { ok: false, error: OFFICE_ONLY };
  const id = posInt(enquiryId);
  if (!id) return { ok: false, error: "That enquiry was not found." };
  const db = await untyped();
  const { data: enq } = await db.from("admission_enquiry").select("class_id").eq("id", id).maybeSingle();
  if (!enq) return { ok: false, error: "That enquiry was not found." };
  const supabase = await createClient();
  const [{ data: sections }, { data: nos }] = await Promise.all([
    supabase.from("section").select("id, name").eq("class_id", enq.class_id).order("name"),
    supabase.from("student").select("admission_no").order("id", { ascending: false }).limit(5000),
  ]);
  return {
    ok: true,
    sections: (sections ?? []).map((s) => ({ id: s.id, name: s.name })),
    suggestedAdmissionNo: nextAdmissionNo((nos ?? []).map((n) => n.admission_no ?? "").filter(Boolean)),
  };
}

// Creates the student, their parent (so the parent can sign in with Google on
// the email given), their class place in the enquiry's year and the profile,
// and links the enquiry, in one database step (public.admit_enquiry, 0621):
// the seat is checked, and the same child already on the rolls here or at
// another campus is refused unless the office says it is a different child.
export async function admitEnquiry(
  enquiryId: number,
  input: { sectionId: number; admissionNo: string; rollNo: string; allowDuplicate?: boolean },
): Promise<Result & { duplicate?: boolean }> {
  const session = await officeSession();
  if (!session) return { ok: false, error: OFFICE_ONLY };
  const id = posInt(enquiryId);
  if (!id) return { ok: false, error: "That enquiry was not found." };
  const roll = text(input.rollNo);
  if (roll && !/^\d{1,4}$/.test(roll)) return { ok: false, error: "Roll no must be a number." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admit_enquiry" as never, {
    p_enquiry: id, p_section: input.sectionId, p_admission_no: text(input.admissionNo), p_roll: roll ? Number(roll) : null, p_allow_duplicate: !!input.allowDuplicate,
  } as never);
  if (error) {
    if (error.code !== "P0001") return { ok: false, error: FAILED };
    if (error.message.startsWith("DUPLICATE: ")) return { ok: false, error: error.message.slice(11), duplicate: true };
    return { ok: false, error: error.message };
  }
  revalidatePath(TAB);
  revalidatePath("/dashboard/students");
  return { ok: true };
}

// --- Offers and the waiting list ---------------------------------------------
const rpcMsg = (e: { message: string } | null, fallback: string) => (e && e.message.length < 160 && !/violates|function|relation/.test(e.message) ? e.message : fallback);

export async function makeOffer(enquiryId: number, until: string): Promise<Result> {
  const session = await officeSession();
  if (!session) return { ok: false, error: OFFICE_ONLY };
  if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) return { ok: false, error: "Enter the date the offer stays open until." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("make_offer" as never, { p_enquiry: enquiryId, p_until: until || null } as never);
  if (error) return { ok: false, error: rpcMsg(error, "Could not make the offer.") };
  revalidatePath(TAB);
  return { ok: true };
}
export async function waitlistApplication(enquiryId: number): Promise<Result> {
  const session = await officeSession();
  if (!session) return { ok: false, error: OFFICE_ONLY };
  const supabase = await createClient();
  const { error } = await supabase.rpc("waitlist_application" as never, { p_enquiry: enquiryId } as never);
  if (error) return { ok: false, error: rpcMsg(error, "Could not put it on the waiting list.") };
  revalidatePath(TAB);
  return { ok: true };
}
export async function withdrawOffer(enquiryId: number, note: string): Promise<Result> {
  const session = await officeSession();
  if (!session) return { ok: false, error: OFFICE_ONLY };
  const supabase = await createClient();
  const { error } = await supabase.rpc("withdraw_offer" as never, { p_enquiry: enquiryId, p_note: note || null } as never);
  if (error) return { ok: false, error: rpcMsg(error, "Could not withdraw the offer.") };
  revalidatePath(TAB);
  return { ok: true };
}
// What the offer letter prints: the institution's letterhead details and the offer.
export async function offerLetterData(enquiryId: number) {
  const session = await getSession();
  if (!session?.isAdminScope) return null;
  const db = await untyped();
  const { data: e } = await db.from("admission_enquiry").select("child_name, guardian_name, date_of_birth, offer_no, offered_at, offer_expires_on, app_fee_amount, app_fee_paid_on, class(name), academic_year(name)").eq("id", enquiryId).maybeSingle();
  if (!e?.offer_no) return null;
  const supabase = await createClient();
  const { data: sc } = await supabase.from("school").select("name, address, phone, email, signatory_name, signatory_title" as "id").eq("id", session.schoolId).maybeSingle();
  return { enquiry: e as unknown as { child_name: string; guardian_name: string; date_of_birth: string | null; offer_no: string; offered_at: string; offer_expires_on: string; app_fee_amount: number | null; app_fee_paid_on: string | null; class: { name: string } | null; academic_year: { name: string } | null },
    school: sc as unknown as { name: string; address: string | null; phone: string | null; email: string | null; signatory_name: string | null; signatory_title: string | null } };
}

export async function acceptAtOffice(enquiryId: number): Promise<Result> {
  const session = await officeSession();
  if (!session) return { ok: false, error: OFFICE_ONLY };
  const supabase = await createClient();
  const { error } = await supabase.rpc("accept_offer_at_office" as never, { p_enquiry: enquiryId } as never);
  if (error) return { ok: false, error: rpcMsg(error, "Could not record the acceptance.") };
  revalidatePath(TAB);
  return { ok: true };
}
