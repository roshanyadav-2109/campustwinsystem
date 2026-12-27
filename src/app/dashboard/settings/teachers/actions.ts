"use server";
import { hw } from "@/lib/words";
import { savedPhone } from "@/lib/phone";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentYear, getSession } from "@/lib/session";
import type { StaffRole } from "@/lib/session";
import { getSetupRoles, erpHandles } from "@/lib/setup-roles";
import { tenantPrefixForSchool, staffPhotoKey, presignPut, publicUrl, urlUnderPrefix, deleteObject } from "@/lib/r2";
import { canSetUp } from "@/lib/roles";
import { isGender } from "@/lib/gender";

// Office-only changes to the staff list and to who teaches what. The database's
// own rules (RLS) also refuse these from anyone but office/principal.

export type ActionResult = { ok: true } | { ok: false; error: string };

const ROLES: StaffRole[] = ["subject_teacher", "class_teacher", "principal", "office", "transport", "management", "support"];

async function officeOnly(): Promise<string | null> {
  const session = await getSession();
  if (!canSetUp(session)) return "Only the office, the main admin or the IT coordinator can make this change.";
  return null;
}

// who teaches what and class teachers: the IT coordinator (0272); with none, the office
async function allotmentsOnly(): Promise<string | null> {
  const denied = await officeOnly();
  if (denied) return denied;
  const r = await getSetupRoles();
  return r.allotments ? null : r.erp_here ? erpHandles(r, "teacher allotments and class teachers") : "Only the office or the IT coordinator can make this change.";
}

function refresh() {
  revalidatePath("/dashboard/settings/teachers");
  revalidatePath("/dashboard/allotments");
  revalidatePath("/dashboard/marks");
  revalidatePath("/dashboard/attendance");
}

function plainError(error: { code?: string; message: string }, duplicate: string): string {
  if (error.code === "23505") return duplicate;
  if (error.code === "42501") return "You are not allowed to make this change.";
  // the database's own plain messages (e.g. only the head of the institution changes the Management role, 0253)
  if (error.code === "P0001") return error.message;
  return `Could not save: ${error.message}`;
}

// ---------------------------------------------------------------------------
// Staff list
// ---------------------------------------------------------------------------
export type StaffInput = {
  fullName: string;
  role: StaffRole;
  employeeCode: string;
  email: string;
  phone: string;
  gender: string;
  qualification?: string;
  appointment?: string;
  joinedOn?: string;
  leftOn?: string;
};
const QUALS = ["phd", "mphil", "net", "set", "pg", "ug", "diploma", "other"], APPTS = ["permanent", "contract", "guest", "visiting", "adhoc"];

function cleanStaff(input: StaffInput) {
  const fullName = input.fullName.trim();
  if (!fullName) return { error: "Please type the person's full name." } as const;
  if (!ROLES.includes(input.role)) return { error: "Please choose a role." } as const;
  const email = input.email.trim();
  if (email && !/^\S+@\S+\.\S+$/.test(email)) return { error: "That email address does not look right." } as const;
  if (!isGender(input.gender)) return { error: "Please choose the person's gender." } as const;
  return {
    row: {
      full_name: fullName,
      gender: input.gender,
      role: input.role,
      employee_code: input.employeeCode.trim() || null,
      email: email || null,
      phone: savedPhone(input.phone),
      ...(input.qualification !== undefined ? { qualification: QUALS.includes(input.qualification) ? input.qualification : null } : {}),
      ...(input.appointment !== undefined ? { appointment: APPTS.includes(input.appointment) ? input.appointment : null } : {}),
      ...(input.joinedOn !== undefined ? { joined_on: /^\d{4}-\d{2}-\d{2}$/.test(input.joinedOn) ? input.joinedOn : null } : {}),
      ...(input.leftOn !== undefined ? { left_on: /^\d{4}-\d{2}-\d{2}$/.test(input.leftOn) ? input.leftOn : null } : {}),
    },
  } as const;
}

export async function addStaff(input: StaffInput): Promise<ActionResult> {
  const denied = await officeOnly();
  if (denied) return { ok: false, error: denied };
  const clean = cleanStaff(input);
  if ("error" in clean) return { ok: false, error: clean.error as string };
  const supabase = await createClient();
  const { error } = await supabase.from("staff").insert(clean.row as never);
  if (error) return { ok: false, error: plainError(error, "Another staff member already has this employee code.") };
  refresh();
  return { ok: true };
}

export async function updateStaff(id: number, input: StaffInput): Promise<ActionResult> {
  const denied = await officeOnly();
  if (denied) return { ok: false, error: denied };
  const clean = cleanStaff(input);
  if ("error" in clean) return { ok: false, error: clean.error as string };
  const supabase = await createClient();
  const { data, error } = await supabase.from("staff").update(clean.row as never).eq("id", id).select("id");
  if (error) return { ok: false, error: plainError(error, "Another staff member already has this employee code.") };
  if (!data?.length) return { ok: false, error: "This staff member could not be found. Please reload the page." };
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Assignments (teacher_allotment) for the current academic year
// ---------------------------------------------------------------------------
export async function addAssignment(input: { staffId: number; sectionId: number; subjectId: number }): Promise<ActionResult> {
  const denied = await allotmentsOnly();
  if (denied) return { ok: false, error: denied };
  if (!input.staffId) return { ok: false, error: "Please choose a teacher." };
  if (!input.sectionId) return { ok: false, error: "Please choose a section." };
  if (!input.subjectId) return { ok: false, error: "Please choose a subject." };
  const year = await getCurrentYear();
  if (!year) return { ok: false, error: await hw("No current school year is set.") };
  const supabase = await createClient();

  const { count } = await supabase
    .from("teacher_allotment")
    .select("id", { count: "exact", head: true })
    .eq("staff_id", input.staffId).eq("section_id", input.sectionId)
    .eq("subject_id", input.subjectId).eq("academic_year_id", year.id);
  if ((count ?? 0) > 0) return { ok: false, error: "This teacher already teaches this subject in this section." };

  const { error } = await supabase.from("teacher_allotment").insert({
    staff_id: input.staffId,
    section_id: input.sectionId,
    subject_id: input.subjectId,
    academic_year_id: year.id,
    is_class_teacher: false,
  });
  if (error) return { ok: false, error: plainError(error, "This teacher already teaches this subject in this section.") };
  refresh();
  return { ok: true };
}

export async function removeAssignment(id: number): Promise<ActionResult> {
  const denied = await allotmentsOnly();
  if (denied) return { ok: false, error: denied };
  const supabase = await createClient();
  const { data: row } = await supabase
    .from("teacher_allotment")
    .select("id, is_class_teacher, subject_id")
    .eq("id", id)
    .maybeSingle();
  if (!row) return { ok: false, error: "This assignment was already removed. Please reload the page." };

  // A class-teacher row that also carries a subject: drop only the subject so
  // the teacher stays class teacher of the section.
  const { error } = row.is_class_teacher && row.subject_id !== null
    ? await supabase.from("teacher_allotment").update({ subject_id: null }).eq("id", id)
    : await supabase.from("teacher_allotment").delete().eq("id", id);
  if (error) return { ok: false, error: plainError(error, "Could not remove this assignment.") };
  refresh();
  return { ok: true };
}

type CtRow = { id: number; staff_id: number; subject_id: number | null };

// Take the class-teacher badge off whoever holds it in a section this year.
// A bare class-teacher row is deleted; a row that also teaches a subject keeps
// the subject and just stops being the class-teacher row.
async function clearClassTeacher(supabase: Awaited<ReturnType<typeof createClient>>, rows: CtRow[]) {
  for (const r of rows) {
    const { error } = r.subject_id === null
      ? await supabase.from("teacher_allotment").delete().eq("id", r.id)
      : await supabase.from("teacher_allotment").update({ is_class_teacher: false }).eq("id", r.id);
    if (error) return error;
  }
  return null;
}

export async function setClassTeacher(input: { sectionId: number; staffId: number }): Promise<ActionResult> {
  const denied = await allotmentsOnly();
  if (denied) return { ok: false, error: denied };
  if (!input.staffId) return { ok: false, error: "Please choose a teacher." };
  const year = await getCurrentYear();
  if (!year) return { ok: false, error: await hw("No current school year is set.") };
  const supabase = await createClient();

  const { data: current, error: readErr } = await supabase
    .from("teacher_allotment")
    .select("id, staff_id, subject_id")
    .eq("section_id", input.sectionId).eq("academic_year_id", year.id).eq("is_class_teacher", true);
  if (readErr) return { ok: false, error: plainError(readErr, "") };
  const previous = (current ?? []) as CtRow[];
  if (previous.length === 1 && previous[0].staff_id === input.staffId) return { ok: true };

  // One class teacher per section per year: clear the old one first.
  const clearErr = await clearClassTeacher(supabase, previous);
  if (clearErr) return { ok: false, error: plainError(clearErr, "") };

  const { data: own } = await supabase
    .from("teacher_allotment")
    .select("id")
    .eq("section_id", input.sectionId).eq("academic_year_id", year.id)
    .eq("staff_id", input.staffId).is("subject_id", null)
    .limit(1).maybeSingle();
  const { error } = own
    ? await supabase.from("teacher_allotment").update({ is_class_teacher: true }).eq("id", own.id)
    : await supabase.from("teacher_allotment").insert({
        staff_id: input.staffId, section_id: input.sectionId, subject_id: null,
        academic_year_id: year.id, is_class_teacher: true,
      });

  if (error) {
    // Put the previous class teacher back so the section is not left without one.
    for (const r of previous) {
      if (r.subject_id === null) {
        await supabase.from("teacher_allotment").insert({
          staff_id: r.staff_id, section_id: input.sectionId, subject_id: null,
          academic_year_id: year.id, is_class_teacher: true,
        });
      } else {
        await supabase.from("teacher_allotment").update({ is_class_teacher: true }).eq("id", r.id);
      }
    }
    return { ok: false, error: plainError(error, "This section already has a class teacher. Please reload the page.") };
  }
  refresh();
  return { ok: true };
}

export async function removeClassTeacher(sectionId: number): Promise<ActionResult> {
  const denied = await allotmentsOnly();
  if (denied) return { ok: false, error: denied };
  const year = await getCurrentYear();
  if (!year) return { ok: false, error: await hw("No current school year is set.") };
  const supabase = await createClient();
  const { data: current, error: readErr } = await supabase
    .from("teacher_allotment")
    .select("id, staff_id, subject_id")
    .eq("section_id", sectionId).eq("academic_year_id", year.id).eq("is_class_teacher", true);
  if (readErr) return { ok: false, error: plainError(readErr, "") };
  const err = await clearClassTeacher(supabase, (current ?? []) as CtRow[]);
  if (err) return { ok: false, error: plainError(err, "") };
  refresh();
  return { ok: true };
}

// ---- Staff photo (office-managed) ----
export type StaffPhotoTicket = { ok: true; uploadUrl: string; publicUrl: string } | { ok: false; error: string };

export async function signStaffPhotoUpload(staffId: number, contentType: string): Promise<StaffPhotoTicket> {
  const denied = await officeOnly();
  if (denied) return { ok: false, error: denied };
  if (!contentType.startsWith("image/")) return { ok: false, error: "Only images can be uploaded." };
  const session = await getSession();
  const prefix = await tenantPrefixForSchool(session!.schoolId);
  const key = staffPhotoKey(prefix, staffId, contentType);
  return { ok: true, uploadUrl: await presignPut(key), publicUrl: publicUrl(key) };
}

export async function saveStaffPhoto(staffId: number, url: string): Promise<ActionResult> {
  const denied = await officeOnly();
  if (denied) return { ok: false, error: denied };
  const session = await getSession();
  const prefix = await tenantPrefixForSchool(session!.schoolId);
  if (!urlUnderPrefix(url, prefix)) return { ok: false, error: "That photo could not be saved." };
  const supabase = await createClient();
  const { data: cur } = await supabase.from("staff").select("photo_path").eq("id", staffId).maybeSingle();
  const old = (cur as { photo_path?: string | null } | null)?.photo_path ?? null;
  if (old && old !== url) await deleteObject(old); // no orphan on replace
  const { error } = await supabase.from("staff").update({ photo_path: url }).eq("id", staffId);
  if (error) return { ok: false, error: error.message };
  refresh();
  return { ok: true };
}

export async function removeStaffPhoto(staffId: number): Promise<ActionResult> {
  const denied = await officeOnly();
  if (denied) return { ok: false, error: denied };
  const supabase = await createClient();
  const { data: cur } = await supabase.from("staff").select("photo_path").eq("id", staffId).maybeSingle();
  await deleteObject((cur as { photo_path?: string | null } | null)?.photo_path ?? null);
  const { error } = await supabase.from("staff").update({ photo_path: null }).eq("id", staffId);
  if (error) return { ok: false, error: error.message };
  refresh();
  return { ok: true };
}

// Schools: tick who runs transport (0257). Colleges use a Transport Manager position instead.
export async function setTransportHead(staffId: number, on: boolean): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_transport_head" as never, { p_staff: staffId, p_on: on } as never);
  if (error) return { ok: false, error: plainError(error, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).") };
  revalidatePath("/dashboard/settings/teachers");
  return { ok: true };
}

// Schools: tick the IT coordinator (0263), who runs the institution's CampusTwin setup.
export async function setErpCoordinator(staffId: number, on: boolean): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_erp_coordinator" as never, { p_staff: staffId, p_on: on } as never);
  if (error) return { ok: false, error: plainError(error, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).") };
  revalidatePath("/dashboard/settings/teachers");
  return { ok: true };
}

// Schools: tick the school nurse / medical officer (0260), who keeps students' medical records.
export async function setMedicalOfficer(staffId: number, on: boolean): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_medical_officer" as never, { p_staff: staffId, p_on: on } as never);
  if (error) return { ok: false, error: plainError(error, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).") };
  revalidatePath("/dashboard/settings/teachers");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Bulk import of staff from Excel or CSV
// ---------------------------------------------------------------------------
export type StaffImportRow = { fullName: string; role: StaffRole; employeeCode: string; email: string; phone: string; gender: string };
export type StaffImportResult = { ok: true; added: number; updated: number } | { ok: false; error: string };

// Adds new staff and updates ones already on file (same employee code, or the
// same email when there is no code). An email that already opens a parent's or
// student's login is refused, because sign-in must point at one person.
export async function importStaff(rows: StaffImportRow[]): Promise<StaffImportResult> {
  const denied = await officeOnly();
  if (denied) return { ok: false, error: denied };
  if (!Array.isArray(rows) || !rows.length) return { ok: false, error: "There is nothing to import." };
  if (rows.length > 1000) return { ok: false, error: "Please import at most 1000 staff at a time." };
  const clean: { full_name: string; gender: string; role: StaffRole; employee_code: string | null; email: string | null; phone: string | null }[] = [];
  for (const [i, r] of rows.entries()) {
    const c = cleanStaff({ ...r, email: (r.email ?? "").toLowerCase() });
    if ("error" in c) return { ok: false, error: `Row ${i + 2}: ${c.error}` };
    clean.push(c.row);
  }
  const supabase = await createClient();
  const emails = clean.map((c) => c.email).filter((e): e is string => !!e);
  if (emails.length) {
    const [gu, su] = await Promise.all([
      supabase.from("guardian").select("email, full_name").in("email", emails),
      supabase.from("student").select("email, full_name").in("email", emails),
    ]);
    const taken = [...(gu.data ?? []), ...(su.data ?? [])][0];
    if (taken) return { ok: false, error: `${taken.email} already signs in as ${taken.full_name}. Use a different email for the staff member.` };
  }
  const { data: existing } = await supabase.from("staff").select("id, employee_code, email, full_name, phone");
  const byCode = new Map((existing ?? []).filter((s) => s.employee_code).map((s) => [String(s.employee_code).toUpperCase(), s.id]));
  const byEmail = new Map((existing ?? []).filter((s) => s.email).map((s) => [String(s.email).toLowerCase(), s.id]));
  // a row with neither code nor email is the same person when name and phone are both the same, so a file sent twice adds nobody twice
  const byName = new Map((existing ?? []).filter((s) => s.phone).map((s) => [`${String(s.full_name).toLowerCase()}|${s.phone}`, s.id]));
  let added = 0, updated = 0;
  for (const c of clean) {
    const id = (c.employee_code && byCode.get(c.employee_code.toUpperCase())) || (c.email && byEmail.get(c.email))
      || (!c.employee_code && !c.email && c.phone && byName.get(`${c.full_name.toLowerCase()}|${c.phone}`)) || null;
    if (id) {
      // A blank cell never wipes what is already on file.
      const patch: Partial<typeof c> = { full_name: c.full_name, role: c.role, gender: c.gender };
      if (c.employee_code) patch.employee_code = c.employee_code;
      if (c.email) patch.email = c.email;
      if (c.phone) patch.phone = c.phone;
      const { error } = await supabase.from("staff").update(patch as never).eq("id", id);
      if (error) return { ok: false, error: `${c.full_name}: ${plainError(error, "another staff member already has this employee code.")} ${added + updated} were saved before this.` };
      updated++;
    } else {
      const { error } = await supabase.from("staff").insert(c as never);
      if (error) return { ok: false, error: `${c.full_name}: ${plainError(error, "another staff member already has this employee code.")} ${added + updated} were saved before this.` };
      added++;
    }
  }
  refresh();
  return { ok: true, added, updated };
}
