"use server";
import { revalidatePath } from "next/cache";
import { savedPhone } from "@/lib/phone";
import { createClient } from "@/lib/supabase/server";
import { getSession, getCurrentYear } from "@/lib/session";
import { getStaffScope } from "@/lib/data/scope";
import {
  checkStudentInput, nextAdmissionNo, parseDate, parseRoll, tidy, LEAVE_REASONS, type LeaveReason,
  type Gender, type ImportRow, type StudentInput,
} from "./rules";
import { genderLabel, isGender } from "@/lib/gender";
import { listStudentsForEdit } from "./data";
import { canSetUp } from "@/lib/roles";

// Every change to a student goes through here. The database's own rules
// (RLS) are the real lock; the checks below only turn its refusals into
// plain words before they happen.

export type Result = { ok: true } | { ok: false; error: string };
export type ImportResult = { ok: true; added: number; updated: number } | { ok: false; error: string };

type Supa = Awaited<ReturnType<typeof createClient>>;

const NOT_ALLOWED = "Only the office or the IT coordinator can do this.";
const TRY_AGAIN = "Something went wrong while saving. Try again.";

function refresh() {
  revalidatePath("/dashboard/students/manage");
  revalidatePath("/dashboard/students");
}

// `withPrincipal`: the principal may also edit a student's details (from the
// Students page); adding, removing and bulk upload stay with the office and the
// IT coordinator (0263 setup tables; CampusTwin Support working as one, 0273).
async function officeContext(withPrincipal = false) {
  const [session, year] = await Promise.all([getSession(), getCurrentYear()]);
  const allowed = canSetUp(session) || (withPrincipal && session?.staffRole === "principal");
  if (!allowed) return { error: NOT_ALLOWED } as const;
  if (!year) return { error: "There is no current academic year set up yet." } as const;
  return { yearId: year.id } as const;
}

const nullIfBlank = (s: string) => (tidy(s) ? tidy(s) : null);

// Saves (or creates) the student's primary parent and links them.
async function saveGuardian(supabase: Supa, studentId: number, g: StudentInput["guardian"], primary = true): Promise<string | null> {
  const fields = {
    full_name: tidy(g.fullName),
    relation: nullIfBlank(g.relation),
    phone: savedPhone(g.phone),
    email: nullIfBlank(g.email)?.toLowerCase() ?? null,
    // occupation, organisation and income are written only when the screen sent them (a bulk upload leaves them alone)
    ...(g.occupation !== undefined ? { occupation: nullIfBlank(g.occupation) } : {}),
    ...(g.organisation !== undefined ? { organisation: nullIfBlank(g.organisation) } : {}),
    ...(g.incomeBand !== undefined ? { income_band: nullIfBlank(g.incomeBand) } : {}),
  };
  // A blank parent name never wipes out the parent already on file.
  if (!fields.full_name) return null;
  if (g.id) {
    const { data, error } = await supabase.from("guardian").update(fields as never).eq("id", g.id).select("id");
    if (error || !data?.length) return "The parent's details could not be saved.";
    return null;
  }
  const { data: created, error } = await supabase.from("guardian").insert(fields as never).select("id").single();
  if (error || !created) return "The parent could not be added.";
  const { error: linkErr } = await supabase
    .from("guardian_student")
    .insert({ guardian_id: created.id, student_id: studentId, is_primary: primary });
  if (linkErr) {
    await supabase.from("guardian").delete().eq("id", created.id);
    return "The parent could not be added.";
  }
  return null;
}

// --- Office: add / edit ------------------------------------------------------

export async function saveStudent(input: StudentInput): Promise<Result> {
  // Editing an existing student is open to the principal too; adding one is not.
  const ctx = await officeContext(!!input.id);
  if ("error" in ctx) return { ok: false, error: ctx.error! };
  const problem = checkStudentInput(input);
  if (problem) return { ok: false, error: problem };

  const supabase = await createClient();
  const dob = input.dob ? (parseDate(input.dob) as string) : null;
  const roll = input.rollNo ? (parseRoll(input.rollNo) as number) : null;
  const studentFields = {
    full_name: tidy(input.fullName),
    admission_no: tidy(input.admissionNo),
    dob,
    gender: input.gender as Gender, // checkStudentInput has made sure one is chosen
    email: nullIfBlank(input.studentEmail)?.toLowerCase() ?? null,
    phone: savedPhone(input.studentPhone),
  };

  // Admission numbers are unique across the whole school, every year.
  const { data: clash } = await supabase
    .from("student").select("id, full_name").eq("admission_no", studentFields.admission_no);
  const other = (clash ?? []).find((s) => s.id !== input.id);
  if (other) return { ok: false, error: `Admission no ${studentFields.admission_no} is already given to ${other.full_name}.` };

  if (input.id) {
    const { data, error } = await supabase.from("student").update(studentFields).eq("id", input.id).select("id");
    if (error || !data?.length) return { ok: false, error: TRY_AGAIN };
    // Their class this year: move the existing enrollment, or enroll them.
    const { error: enrErr } = await supabase
      .from("student_enrollment")
      .upsert(
        { student_id: input.id, academic_year_id: ctx.yearId, section_id: input.sectionId!, roll_no: roll },
        { onConflict: "student_id,academic_year_id" },
      );
    if (enrErr) return { ok: false, error: "The details were saved, but the class could not be changed." };
    const gErr = (await saveGuardian(supabase, input.id, input.guardian)) ?? (input.second ? await saveGuardian(supabase, input.id, input.second, !input.guardian.id && !tidy(input.guardian.fullName)) : null);
    if (gErr) return { ok: false, error: gErr };
    refresh();
    return { ok: true };
  }

  const { data: created, error } = await supabase.from("student").insert(studentFields).select("id").single();
  if (error || !created) {
    return { ok: false, error: error?.code === "23505" ? `Admission no ${studentFields.admission_no} is already used.` : TRY_AGAIN };
  }
  const { error: enrErr } = await supabase
    .from("student_enrollment")
    .insert({ student_id: created.id, academic_year_id: ctx.yearId, section_id: input.sectionId!, roll_no: roll });
  if (enrErr) {
    // Without a class the new record is half-made; take it back out.
    await supabase.from("student").delete().eq("id", created.id);
    return { ok: false, error: TRY_AGAIN };
  }
  const gErr = (await saveGuardian(supabase, created.id, { ...input.guardian, id: null })) ?? (input.second ? await saveGuardian(supabase, created.id, { ...input.second, id: null }, !tidy(input.guardian.fullName)) : null);
  refresh();
  if (gErr) return { ok: false, error: `The student was added, but ${gErr.charAt(0).toLowerCase()}${gErr.slice(1)} Open Edit to try again.` };
  return { ok: true };
}

// The next free admission number in the institution's own pattern, to prefill Add student
// (the same suggestion the Admit step on an enquiry gives).
export async function suggestAdmissionNo(): Promise<string> {
  const ctx = await officeContext();
  if ("error" in ctx) return "";
  const supabase = await createClient();
  const [{ data }, year] = await Promise.all([
    supabase.from("student").select("admission_no").order("id", { ascending: false }).limit(5000), getCurrentYear()]);
  // the year in a pattern like VCSU/2026/0001 is the current academic year's first year ("2026-27" -> 2026)
  const startYear = Number(year?.name.match(/(19|20)\d{2}/)?.[0]) || null;
  return nextAdmissionNo((data ?? []).map((n) => n.admission_no ?? "").filter(Boolean), startYear);
}

// A class's students as rows of the upload sheet, so the office can change many in Excel
// and upload the same file back (blank cells never wipe anything).
export async function studentsForEdit(sectionId: number | null): Promise<{ ok: true; rows: string[][] } | { ok: false; error: string }> {
  const ctx = await officeContext();
  if ("error" in ctx) return { ok: false, error: ctx.error! };
  if (sectionId !== null && (!Number.isInteger(sectionId) || sectionId <= 0)) return { ok: false, error: TRY_AGAIN };
  try {
    const list = await listStudentsForEdit(ctx.yearId, sectionId);
    const dmy = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");
    list.sort((a, b) => (a.classSection ?? "").localeCompare(b.classSection ?? "", undefined, { numeric: true })
      || (a.rollNo ?? 9999) - (b.rollNo ?? 9999) || a.fullName.localeCompare(b.fullName));
    return {
      ok: true,
      rows: list.map((s) => [
        s.fullName, s.admissionNo, dmy(s.dob), genderLabel(s.gender), s.classSection ?? "", s.rollNo == null ? "" : String(s.rollNo),
        s.guardian?.fullName ?? "", s.guardian?.relation ?? "", s.guardian?.phone ?? "", s.guardian?.email ?? "", s.email ?? "", s.phone ?? "",
      ]),
    };
  } catch {
    return { ok: false, error: TRY_AGAIN };
  }
}

// --- Office: left the school ---------------------------------------------------

export type LeaveResult = { ok: true } | { ok: false; error: string; dues?: boolean };

// Marks a student as left through public.student_leave (0620): one place that sets the status and
// reason, closes the class place, checks dues, revokes the ID card and tells other products. Undo
// goes through public.student_return.
export async function setStudentLeft(
  studentId: number, left: boolean,
  opts?: { reason: LeaveReason; on?: string; note?: string; confirmDues?: boolean },
): Promise<LeaveResult> {
  const ctx = await officeContext();
  if ("error" in ctx) return { ok: false, error: ctx.error! };
  if (!Number.isInteger(studentId) || studentId <= 0) return { ok: false, error: TRY_AGAIN };
  const supabase = await createClient();
  if (!left) {
    const { error } = await supabase.rpc("student_return" as never, { p_student: studentId, p_note: opts?.note?.trim() || null } as never);
    if (error) return { ok: false, error: error.code === "P0001" ? error.message : TRY_AGAIN };
    refresh();
    return { ok: true };
  }
  if (!opts || !(LEAVE_REASONS as readonly string[]).includes(opts.reason)) return { ok: false, error: "Choose why the student is leaving." };
  const on = opts.on && /^\d{4}-\d{2}-\d{2}$/.test(opts.on) ? opts.on : null;
  const { error } = await supabase.rpc("student_leave" as never, {
    p_student: studentId, p_reason: opts.reason, p_on: on, p_note: opts.note?.trim().slice(0, 200) || null, p_confirm_dues: !!opts.confirmDues,
  } as never);
  if (error) {
    if (error.code !== "P0001") return { ok: false, error: TRY_AGAIN };
    return { ok: false, error: error.message, dues: error.message.startsWith("Open dues") };
  }
  refresh();
  return { ok: true };
}

// --- Office: bulk upload --------------------------------------------------------

// Which of these admission numbers are already in the school (so the preview
// can say "will update" instead of "new").
export async function findExistingAdmissionNos(admissionNos: string[]): Promise<string[]> {
  const ctx = await officeContext();
  if ("error" in ctx) return [];
  const list = [...new Set(admissionNos.map(tidy).filter(Boolean))].slice(0, 5000);
  if (!list.length) return [];
  const supabase = await createClient();
  const found: string[] = [];
  for (let i = 0; i < list.length; i += 300) {
    const { data } = await supabase.from("student").select("admission_no").in("admission_no", list.slice(i, i + 300));
    for (const r of data ?? []) found.push(r.admission_no);
  }
  return found;
}

const MAX_IMPORT = 2000;

// Adds or updates students by admission no. Blank cells never wipe out what is
// already saved: only filled-in columns are written for existing students.
export async function importStudents(rows: ImportRow[]): Promise<ImportResult> {
  const ctx = await officeContext();
  if ("error" in ctx) return { ok: false, error: ctx.error! };
  if (!Array.isArray(rows) || !rows.length) return { ok: false, error: "There are no students to import." };
  if (rows.length > MAX_IMPORT) return { ok: false, error: `Upload at most ${MAX_IMPORT} students at a time.` };

  const supabase = await createClient();
  const { data: secs } = await supabase.from("section").select("id");
  const validSections = new Set((secs ?? []).map((s) => s.id));

  // Check every row again here; the browser's preview is only a convenience.
  const seen = new Set<string>();
  for (const r of rows) {
    const adm = tidy(r.admissionNo);
    const bad =
      !tidy(r.fullName) || !adm || seen.has(adm.toUpperCase()) ||
      !r.sectionId || !validSections.has(r.sectionId) ||
      (r.dob !== null && parseDate(r.dob) === "bad") ||
      !isGender(r.gender) ||
      (r.rollNo !== null && (!Number.isInteger(r.rollNo) || r.rollNo < 1 || r.rollNo > 9999)) ||
      (!!tidy(r.studentEmail) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(tidy(r.studentEmail)));
    if (bad) return { ok: false, error: `Line ${r.line} has a problem. Fix the file and upload it again.` };
    seen.add(adm.toUpperCase());
  }

  const existing = new Set((await findExistingAdmissionNos(rows.map((r) => r.admissionNo))).map((a) => a.toUpperCase()));

  // A student who has left is not put back in a class by an upload (their status would stay "left").
  // Bring them back first in Left the school / college / university (0621).
  const existingList = [...existing];
  const leftNos: string[] = [];
  for (let i = 0; i < existingList.length; i += 300) {
    const chunk = rows.map((r) => tidy(r.admissionNo)).filter((a) => existing.has(a.toUpperCase())).slice(i, i + 300);
    if (!chunk.length) break;
    const { data } = await supabase.from("student").select("admission_no, status").in("admission_no", chunk);
    for (const s of (data ?? []) as { admission_no: string; status: string }[]) {
      if (!["active", "suspended", "completed_pending"].includes(s.status)) leftNos.push(s.admission_no);
    }
  }
  if (leftNos.length) {
    const place = (await getSession())?.school.edition ?? "school";
    return { ok: false, error: `These students have left: ${leftNos.slice(0, 10).join(", ")}${leftNos.length > 10 ? ` and ${leftNos.length - 10} more` : ""}. Remove them from the file, or bring them back first (Left the ${place}, Bring back).` };
  }

  // 1. Students. Rows are grouped by which optional columns are filled in, so
  //    each upsert writes only those columns and leaves the rest alone.
  const groups = new Map<string, Record<string, unknown>[]>();
  for (const r of rows) {
    const rec: Record<string, unknown> = { admission_no: tidy(r.admissionNo), full_name: tidy(r.fullName) };
    if (r.dob) rec.dob = r.dob;
    if (r.gender) rec.gender = r.gender;
    if (tidy(r.studentEmail)) rec.email = tidy(r.studentEmail).toLowerCase();
    if (tidy(r.studentPhone)) rec.phone = savedPhone(r.studentPhone);
    const key = Object.keys(rec).join(",");
    groups.set(key, [...(groups.get(key) ?? []), rec]);
  }
  const idByAdm = new Map<string, number>();
  for (const recs of groups.values()) {
    for (let i = 0; i < recs.length; i += 500) {
      const { data, error } = await supabase
        .from("student")
        .upsert(recs.slice(i, i + 500) as never, { onConflict: "school_id,admission_no" })
        .select("id, admission_no");
      if (error) return { ok: false, error: `${TRY_AGAIN} (${idByAdm.size} students were saved before it stopped.)` };
      for (const s of (data ?? []) as { id: number; admission_no: string }[]) idByAdm.set(s.admission_no.toUpperCase(), s.id);
    }
  }

  // 2. This year's class and roll no.
  const withRoll: Record<string, unknown>[] = [];
  const withoutRoll: Record<string, unknown>[] = [];
  for (const r of rows) {
    const id = idByAdm.get(tidy(r.admissionNo).toUpperCase());
    if (!id) continue;
    const rec: Record<string, unknown> = { student_id: id, academic_year_id: ctx.yearId, section_id: r.sectionId };
    if (r.rollNo !== null) { rec.roll_no = r.rollNo; withRoll.push(rec); } else withoutRoll.push(rec);
  }
  for (const recs of [withRoll, withoutRoll]) {
    for (let i = 0; i < recs.length; i += 500) {
      const { error } = await supabase
        .from("student_enrollment")
        .upsert(recs.slice(i, i + 500) as never, { onConflict: "student_id,academic_year_id" });
      if (error) {
        refresh();
        return { ok: false, error: "The students were saved, but some could not be put in their class. Upload the file again." };
      }
    }
  }

  // 3. Parents: update the student's existing parent, or add one, all in one database step (0780)
  //    so a list of 2000 finishes within the hosting limits. Blank cells keep what is saved.
  const parentRows = rows.filter((r) => tidy(r.parentName) && idByAdm.has(tidy(r.admissionNo).toUpperCase()));
  if (parentRows.length) {
    const { error } = await supabase.rpc("import_student_parents" as never, {
      p_rows: parentRows.map((r) => ({
        student_id: idByAdm.get(tidy(r.admissionNo).toUpperCase())!,
        full_name: tidy(r.parentName), relation: tidy(r.relation), phone: savedPhone(r.phone) ?? "", email: tidy(r.email),
      })),
    } as never);
    if (error) {
      refresh();
      return { ok: false, error: "The students were saved, but the parents could not be saved. Upload the file again." };
    }
  }

  refresh();
  let added = 0;
  for (const r of rows) if (!existing.has(tidy(r.admissionNo).toUpperCase())) added++;
  return { ok: true, added, updated: rows.length - added };
}

// --- Class teacher (and office) from the Students page --------------------------

// A class teacher may change name, date of birth, gender, roll no, the
// student's email and the parent's contact for students in their own class this year. Not the class
// and not the admission no.
export async function updateStudentDetails(input: StudentInput): Promise<Result> {
  const [session, year, scope] = await Promise.all([getSession(), getCurrentYear(), getStaffScope()]);
  if (!session?.staffId || !year || !input.id) return { ok: false, error: "You can't change this student's details." };
  const problem = checkStudentInput(input, true);
  if (problem) return { ok: false, error: problem };

  const supabase = await createClient();
  const { data: enr } = await supabase
    .from("student_enrollment")
    .select("id, section_id")
    .eq("student_id", input.id)
    .eq("academic_year_id", year.id)
    .maybeSingle();
  const isOffice = session.staffRole === "office" || session.staffRole === "principal";
  const ownClass = !!enr && scope.sectionMeta.some((m) => m.id === enr.section_id && m.isClassTeacher);
  if (!enr || (!isOffice && !ownClass)) {
    return { ok: false, error: "You can only change details of students in your own class." };
  }

  const blocked = "Your changes could not be saved. Ask the office to update these details.";
  const { data: s, error } = await supabase
    .from("student")
    .update({
      full_name: tidy(input.fullName),
      dob: input.dob ? (parseDate(input.dob) as string) : null,
      gender: input.gender as Gender,
      email: nullIfBlank(input.studentEmail)?.toLowerCase() ?? null,
      phone: savedPhone(input.studentPhone),
    })
    .eq("id", input.id)
    .select("id");
  if (error || !s?.length) return { ok: false, error: blocked };

  const roll = input.rollNo ? (parseRoll(input.rollNo) as number) : null;
  const { data: e, error: eErr } = await supabase
    .from("student_enrollment").update({ roll_no: roll }).eq("id", enr.id).select("id");
  if (eErr || !e?.length) return { ok: false, error: "The details were saved, but the roll no could not be changed." };

  const g = input.guardian;
  if (g.id) {
    const gErr = await saveGuardian(supabase, input.id, g);
    if (gErr) return { ok: false, error: gErr };
  } else if (tidy(g.fullName)) {
    // Adding a brand-new parent record is the office's job.
    if (!isOffice) return { ok: false, error: "The details were saved. This student has no parent on record yet — ask the office to add one." };
    const gErr = await saveGuardian(supabase, input.id, g);
    if (gErr) return { ok: false, error: gErr };
  }
  const g2 = input.second;
  if (g2 && (g2.id || (isOffice && tidy(g2.fullName)))) {
    const gErr = await saveGuardian(supabase, input.id, g2, false);
    if (gErr) return { ok: false, error: gErr };
  }
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// More details for students already on the roll (profile and identity columns)
// ---------------------------------------------------------------------------
export async function importStudentDetails(rows: import("./details-rules").DetailsRow[]): Promise<{ ok: true; updated: number; unknown: string[] } | { ok: false; error: string }> {
  const session = await getSession();
  if (!session?.staffId || !canSetUp(session)) return { ok: false, error: "Only the office, the main admin or the IT coordinator can upload student details." };
  if (!Array.isArray(rows) || !rows.length) return { ok: false, error: "There are no rows to save." };
  if (rows.length > 3000) return { ok: false, error: "Upload at most 3000 students at a time." };
  if (rows.some((r) => r.errors?.length)) return { ok: false, error: "Some rows have problems. Fix the file and upload it again." };
  const supabase = await createClient();
  const db = supabase as unknown as { from: (t: string) => ReturnType<typeof supabase.from> };

  // Admission numbers to student ids, for students of this school.
  const wanted = [...new Set(rows.map((r) => r.admissionNo.trim()))];
  const idByAdm = new Map<string, number>();
  for (let i = 0; i < wanted.length; i += 300) {
    const { data } = await supabase.from("student").select("id, admission_no").in("admission_no", wanted.slice(i, i + 300));
    for (const s of data ?? []) idByAdm.set(s.admission_no.toUpperCase(), s.id);
  }
  const unknown = wanted.filter((a) => !idByAdm.has(a.toUpperCase()));

  // Write only the columns each row fills, grouped so one upsert writes one shape.
  const save = async (table: "student_profile" | "student_identity", pick: (r: import("./details-rules").DetailsRow) => Record<string, unknown>) => {
    const groups = new Map<string, Record<string, unknown>[]>();
    for (const r of rows) {
      const id = idByAdm.get(r.admissionNo.trim().toUpperCase());
      const vals = pick(r);
      if (!id || !Object.keys(vals).length) continue;
      const rec = { student_id: id, ...vals };
      const key = Object.keys(rec).sort().join(",");
      groups.set(key, [...(groups.get(key) ?? []), rec]);
    }
    for (const recs of groups.values()) {
      for (let i = 0; i < recs.length; i += 500) {
        const { error } = await db.from(table).upsert(recs.slice(i, i + 500) as never, { onConflict: "student_id" });
        if (error) return error.code === "23505" ? "Two students have the same APAAR ID or PEN." : "Some details could not be saved. Try again.";
      }
    }
    return null;
  };
  const e1 = await save("student_profile", (r) => r.profile);
  if (e1) return { ok: false, error: e1 };
  const e2 = await save("student_identity", (r) => r.identity);
  if (e2) return { ok: false, error: e2 };
  // parent occupation, organisation and income go to each student's primary parent (the first link, primary first)
  const gRows = rows.filter((r) => Object.keys(r.guardian ?? {}).length && idByAdm.has(r.admissionNo.trim().toUpperCase()));
  if (gRows.length) {
    const sids = [...new Set(gRows.map((r) => idByAdm.get(r.admissionNo.trim().toUpperCase())!))];
    const primary = new Map<number, number>();
    for (let i = 0; i < sids.length; i += 300) {
      const { data } = await supabase.from("guardian_student").select("student_id, guardian_id, is_primary").in("student_id", sids.slice(i, i + 300)).order("is_primary", { ascending: false });
      for (const l of data ?? []) if (!primary.has(l.student_id)) primary.set(l.student_id, l.guardian_id);
    }
    for (const r of gRows) {
      const gid = primary.get(idByAdm.get(r.admissionNo.trim().toUpperCase())!);
      if (!gid) continue;
      const { error } = await supabase.from("guardian").update(r.guardian as never).eq("id", gid);
      if (error) return { ok: false, error: "Some parent details could not be saved. Try again." };
    }
  }
  refresh();
  return { ok: true, updated: rows.filter((r) => idByAdm.has(r.admissionNo.trim().toUpperCase())).length, unknown };
}
