"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

// Outside courses (SWAYAM, NPTEL, MOOCs) at course registration (0870): the institution's rule and list, the
// student's registration. Colleges and universities only; the database checks every permission again.
type R = { ok: true; message?: string } | { ok: false; error: string };
const PATH = "/dashboard/courses";
const clean = (e: { message: string; code?: string } | null, f: string) =>
  e && (e.code === "P0001" || (e.message.length < 200 && !/violates|function|relation|column|permission/.test(e.message))) ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`;
async function rpc(fn: string, args: Record<string, unknown>) {
  const supabase = await createClient();
  return supabase.rpc(fn as never, args as never);
}
async function higherEd() {
  const s = await getSession();
  return !!s?.school.higherEd;
}
const num = (v: string) => (v.trim() === "" ? null : Number(v));

export type OutsideRule = "report" | "list" | "all" | "free";

// ---------- the desk ----------
export async function saveOutsideRule(rule: OutsideRule | "", programmeId: number | null): Promise<R> {
  if (!(await higherEd())) return { ok: false, error: "Outside courses are for colleges and universities." };
  const { error } = await rpc("set_outside_rule", { p_rule: rule || null, p_programme: programmeId });
  if (error) return { ok: false, error: clean(error, "Could not save the rule.") };
  revalidatePath(PATH);
  return { ok: true, message: "Rule saved." };
}
export type OutsideCourseInput = { programmeId: number | null; semesterNo: string; platform: string; courseName: string; provider: string; courseCode: string; link: string; credits: string };
export async function saveOutsideCourse(id: number | null, f: OutsideCourseInput): Promise<R> {
  if (!(await higherEd())) return { ok: false, error: "Outside courses are for colleges and universities." };
  const sem = num(f.semesterNo); const credits = num(f.credits);
  if (sem != null && !(Number.isInteger(sem) && sem >= 1)) return { ok: false, error: "Check the semester." };
  if (credits != null && !Number.isFinite(credits)) return { ok: false, error: "Check the credits." };
  const { error } = await rpc("save_outside_course", { p_id: id, p_programme: f.programmeId, p_semester_no: sem, p_platform: f.platform, p_course_name: f.courseName,
    p_provider: f.provider, p_course_code: f.courseCode, p_link: f.link, p_credits: credits });
  if (error) return { ok: false, error: clean(error, "Could not save the course.") };
  revalidatePath(PATH);
  return { ok: true, message: id ? "Course saved." : "Added to the list." };
}
export async function removeOutsideCourse(id: number): Promise<R> {
  const { error } = await rpc("remove_outside_course", { p_id: id });
  if (error) return { ok: false, error: clean(error, "Could not remove the course.") };
  revalidatePath(PATH);
  return { ok: true, message: "Removed from the list. Students already registered keep it." };
}

// ---------- the student ----------
export async function registerOutsideCourse(semesterId: number, studentId: number, courseId: number | null,
  f: { platform: string; courseName: string; provider: string; courseCode: string; link: string; credits: string } | null): Promise<R> {
  const credits = f ? num(f.credits) : null;
  if (credits != null && !Number.isFinite(credits)) return { ok: false, error: "Check the credits." };
  const { error } = await rpc("register_outside_course", { p_semester: semesterId, p_student: studentId, p_course: courseId,
    p_platform: f?.platform ?? null, p_course_name: f?.courseName ?? null, p_provider: f?.provider ?? null, p_course_code: f?.courseCode ?? null, p_link: f?.link ?? null, p_credits: credits });
  if (error) return { ok: false, error: clean(error, "Could not register the course.") };
  revalidatePath(PATH);
  return { ok: true, message: "Registered. Report it under Outside credits when you finish." };
}
export async function dropOutsideCourse(id: number): Promise<R> {
  const { error } = await rpc("drop_outside_course", { p_id: id });
  if (error) return { ok: false, error: clean(error, "Could not drop the course.") };
  revalidatePath(PATH);
  return { ok: true, message: "Dropped." };
}
