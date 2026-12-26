"use server";
import { termKinds } from "@/lib/terms";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";
import { canSetUp } from "@/lib/roles";

// Settings → Programmes and courses (colleges and universities, office).
type R = { ok: true; message?: string } | { ok: false; error: string };
const PATH = "/dashboard/settings/programmes";
const office = async () => canSetUp(await getSession());
const msg = (e: { message: string } | null, f: string) => (e ? (e.message.includes("duplicate") ? "That code is already used." : e.message.length < 120 && !e.message.includes("violates") ? e.message : f) : f);

export async function addDepartment(code: string, name: string): Promise<R> {
  if (!(await office())) return { ok: false, error: "Only the office can change programmes." };
  if (!code.trim() || !name.trim()) return { ok: false, error: "Give a code and a name." };
  const supabase = await createClient();
  const { error } = await supabase.from("department" as never).insert({ code: code.trim().toUpperCase().slice(0, 12), name: name.trim().slice(0, 80) } as never);
  if (error) return { ok: false, error: msg(error, "Could not add.") };
  revalidatePath(PATH); return { ok: true, message: "Department added." };
}

export async function addProgramme(input: { departmentId: number | null; code: string; name: string; level: string; regulation: string; years: string; semesters: string; credits: string; maxPerSem?: string; minPerSem?: string; intake?: string }): Promise<R> {
  if (!(await office())) return { ok: false, error: "Only the office can change programmes." };
  if (!input.code.trim() || !input.name.trim() || !/^\d$/.test(input.years) || !/^\d{1,2}$/.test(input.semesters)) return { ok: false, error: "Give code, name, years and semesters." };
  const supabase = await createClient();
  const { error } = await supabase.from("programme" as never).insert({ department_id: input.departmentId, code: input.code.trim().toUpperCase().slice(0, 16), name: input.name.trim().slice(0, 100),
    level: ["diploma", "ug", "pg", "phd"].includes(input.level) ? input.level : "ug", regulation: input.regulation.trim().slice(0, 20) || "R2024",
    years: Number(input.years), semesters: Number(input.semesters), total_credits: input.credits ? Number(input.credits) : null,
    max_credits_per_semester: input.maxPerSem && Number(input.maxPerSem) > 0 ? Number(input.maxPerSem) : null,
    min_credits_per_semester: input.minPerSem && Number(input.minPerSem) > 0 ? Number(input.minPerSem) : null, intake: input.intake && /^\d{1,5}$/.test(input.intake) ? Number(input.intake) : null } as never);
  if (error) return { ok: false, error: msg(error, "Could not add.") };
  revalidatePath(PATH); return { ok: true, message: "Programme added." };
}

export async function addCourse(input: { programmeId: number; semester: string; code: string; name: string; kind: string; l: string; t: string; p: string; credits: string; group: string; seats?: string }): Promise<R> {
  if (!(await office())) return { ok: false, error: "Only the office can change programmes." };
  if (!input.code.trim() || !input.name.trim() || (input.kind !== "audit" && !/^\d{1,2}(\.\d)?$/.test(input.credits)) || !/^\d{1,2}$/.test(input.semester)) return { ok: false, error: "Give code, name, credits and semester." };
  const audit = input.kind === "audit";   // attended only: the database keeps its credits at 0
  const supabase = await createClient();
  const { data: prog } = await supabase.from("programme" as never).select("department_id").eq("id", input.programmeId).maybeSingle();
  // a course code already in use is the same course offered to this programme too (a shared elective)
  const code = input.code.trim().toUpperCase().slice(0, 16);
  const { data: existing } = await supabase.schema("acad" as never).from("course" as never).select("id").eq("code", code).maybeSingle();
  const { data: c, error } = existing ? { data: existing, error: null } : await supabase.schema("acad" as never).from("course" as never).insert({ department_id: (prog as { department_id: number | null } | null)?.department_id ?? null,
    code, name: input.name.trim().slice(0, 120), kind: audit ? "core" : input.kind, ...(audit ? { audit: true } : {}),
    lecture: Number(input.l) || 0, tutorial: Number(input.t) || 0, practical: Number(input.p) || 0, credits: audit ? 0 : Number(input.credits) } as never).select("id").single();
  if (error || !c) return { ok: false, error: msg(error, "Could not add the course.") };
  const seats = input.seats && /^\d{1,4}$/.test(input.seats) ? Number(input.seats) : null;
  const { error: e2 } = await supabase.schema("acad" as never).from("programme_course" as never).insert({ programme_id: input.programmeId, course_id: (c as { id: number }).id, semester_no: Number(input.semester), elective_group: input.group.trim().slice(0, 30) || null, seat_limit: seats } as never);
  if (e2) {
    if (!existing) await supabase.schema("acad" as never).from("course" as never).delete().eq("id", (c as { id: number }).id);   // no orphan course
    return { ok: false, error: msg(e2, "Could not place the course.") };
  }
  revalidatePath(PATH); return { ok: true, message: existing ? "The existing course is now offered here too." : "Course added." };
}

export async function removeFromProgramme(id: number): Promise<R> {
  if (!(await office())) return { ok: false, error: "Only the office can change programmes." };
  const supabase = await createClient();
  const { error } = await supabase.schema("acad" as never).from("programme_course" as never).delete().eq("id", id);
  if (error) return { ok: false, error: "Could not remove." };
  revalidatePath(PATH); return { ok: true, message: "Removed." };
}

// The current semester decides registration, the register and the timetable.
export async function setCurrentSemester(id: number): Promise<R> {
  if (!(await office())) return { ok: false, error: "Only the office can change the semester." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_current_semester" as never, { p_semester: id } as never);
  if (error) return { ok: false, error: "Could not change the semester." };
  revalidatePath(PATH); revalidatePath("/dashboard/courses");
  return { ok: true, message: "Current semester changed." };
}

export async function addSemester(kind: string, startsOn: string, endsOn: string, closes = ""): Promise<R> {
  if (!(await office())) return { ok: false, error: "Only the office can change the semester." };
  if (!["odd", "even", "summer", ...termKinds(3), ...termKinds(4)].includes(kind) || !/^\d{4}-\d{2}-\d{2}$/.test(startsOn) || !/^\d{4}-\d{2}-\d{2}$/.test(endsOn) || endsOn <= startsOn) return { ok: false, error: "Give the kind and both dates." };
  const { getCurrentYear } = await import("@/lib/session");
  const year = await getCurrentYear();
  if (!year) return { ok: false, error: "No current year." };
  const supabase = await createClient();
  const { error } = await supabase.from("semester" as never).insert({ academic_year_id: year.id, kind, starts_on: startsOn, ends_on: endsOn, registration_closes: /^\d{4}-\d{2}-\d{2}$/.test(closes) ? closes : null } as never);
  if (error) return { ok: false, error: msg(error, "Could not add.") };
  revalidatePath(PATH); return { ok: true, message: "Semester added." };
}

// Semesters, trimesters or quarters: refused by the database once students are registered.
export async function setTermsPerYear(terms: number): Promise<R> {
  if (!(await office())) return { ok: false, error: "Only the office can change this." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_terms_per_year" as never, { p_terms: terms } as never);
  if (error) return { ok: false, error: msg(error, "Could not change it.") };
  revalidatePath(PATH); return { ok: true, message: "Changed." };
}

// Sanctioned intake (seats a year), for NAAC and AISHE returns.
export async function setIntake(programmeId: number, intake: string): Promise<R> {
  if (!(await office())) return { ok: false, error: "Only the office can change programmes." };
  if (intake.trim() && !/^\d{1,5}$/.test(intake.trim())) return { ok: false, error: "Intake is a whole number." };
  const supabase = await createClient();
  const { error } = await supabase.from("programme" as never).update({ intake: intake.trim() ? Number(intake) : null } as never).eq("id", programmeId);
  if (error) return { ok: false, error: msg(error, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).") };
  revalidatePath(PATH); return { ok: true, message: "Intake saved." };
}

// one seat limit for a course across every programme that offers it (empty: each programme's own limit)
export async function setSharedSeats(courseId: number, seats: string): Promise<R> {
  if (!(await office())) return { ok: false, error: "Only the office can change programmes." };
  if (seats.trim() && !/^\d{1,4}$/.test(seats.trim())) return { ok: false, error: "Seats are a whole number." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_course_shared_seats" as never, { p_course: courseId, p_limit: seats.trim() ? Number(seats) : null } as never);
  if (error) return { ok: false, error: msg(error, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).") };
  revalidatePath(PATH); return { ok: true, message: seats.trim() ? `Shared limit: ${Number(seats)} seats across programmes.` : "Each programme's own seat limit applies." };
}
export async function addPrerequisite(courseId: number, needsId: number, kind: "passed" | "taken"): Promise<R> {
  if (!(await office())) return { ok: false, error: "Only the office can change programmes." };
  if (!courseId || !needsId) return { ok: false, error: "Choose both courses." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_course_prerequisite" as never, { p_course: courseId, p_needs: needsId, p_kind: kind } as never);
  if (error) return { ok: false, error: msg(error, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).") };
  revalidatePath(PATH); return { ok: true, message: "Prerequisite saved." };
}
export async function removePrerequisite(id: number): Promise<R> {
  if (!(await office())) return { ok: false, error: "Only the office can change programmes." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_course_prerequisite" as never, { p_id: id } as never);
  if (error) return { ok: false, error: msg(error, "Could not remove.") };
  revalidatePath(PATH); return { ok: true, message: "Removed." };
}

// A class (a year of a programme, for example "B.Com Year 1") and the programme and year it stands for.
export async function setClassProgramme(classId: number, programmeId: number | null, yearNo: number | null): Promise<R> {
  if (!(await office())) return { ok: false, error: "Only the office can change programmes." };
  if (!Number.isInteger(classId)) return { ok: false, error: "Unknown class." };
  if ((programmeId == null) !== (yearNo == null)) return { ok: false, error: "Choose both the programme and the year, or neither." };
  const supabase = await createClient();
  if (programmeId != null) {
    const { data: prog } = await supabase.from("programme" as never).select("years").eq("id", programmeId).maybeSingle();
    const years = (prog as { years?: number } | null)?.years;
    if (!years) return { ok: false, error: "Unknown programme." };
    if (!yearNo || yearNo < 1 || yearNo > years) return { ok: false, error: `This programme has ${years} year${years === 1 ? "" : "s"}.` };
  }
  const { error } = await supabase.from("class").update({ programme_id: programmeId, year_no: yearNo } as never).eq("id", classId);
  if (error) return { ok: false, error: msg(error, "Could not save.") };
  revalidatePath(PATH);
  return { ok: true, message: "Saved." };
}
