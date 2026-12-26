"use server";
// Specialisations (1120) and the rules that place students into course groups (1121). The database checks who may do what.
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

type R = { ok: true; message: string } | { ok: false; error: string };
const PATH = "/dashboard/settings/programmes";
const ids = (l: number[]) => l.filter((x) => Number.isInteger(x) && x > 0);
const date = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);

async function call<T = unknown>(fn: string, args: Record<string, unknown>, failed: string): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  if (!(await getSession())?.school.higherEd) return { ok: false, error: "This is for colleges and universities." };
  const { data, error } = await (await createClient()).rpc(fn as never, args as never);
  if (error) return { ok: false, error: error.message.length < 160 && !/violates|syntax|function/i.test(error.message) ? error.message : failed };
  return { ok: true, data: data as T };
}
async function save(fn: string, args: Record<string, unknown>, message: string | ((n: number) => string)): Promise<R> {
  const r = await call<number>(fn, args, "It could not be saved. Try again.");
  if (!r.ok) return r;
  revalidatePath(PATH); revalidatePath("/dashboard/courses");
  return { ok: true, message: typeof message === "string" ? message : message(Number(r.data ?? 0)) };
}
const students = (n: number) => `${n} ${n === 1 ? "student" : "students"}`;

export type SpecialisationInput = { programmeId: number; code: string; name: string; from: string; seats: string; chooseFrom: string; chooseUntil: string; courses: number[] };
export async function saveSpecialisation(id: number | null, i: SpecialisationInput): Promise<R> {
  const seats = i.seats.trim();
  if (seats && !/^[1-9]\d{0,3}$/.test(seats)) return { ok: false, error: "Seats are a whole number, 1 or more." };
  return save("specialisation_save", { p_id: id, p: { programme_id: i.programmeId, code: i.code.trim(), name: i.name.trim(), from_semester: Number(i.from) || 1, seats: seats ? Number(seats) : null, choose_from: date(i.chooseFrom), choose_until: date(i.chooseUntil), courses: ids(i.courses) } }, "Specialisation saved");
}
export async function removeSpecialisation(id: number): Promise<R> { return save("specialisation_remove", { p_id: id }, "Specialisation removed"); }
export async function placeInSpecialisation(id: number | null, programmeId: number, list: number[]): Promise<R> {
  return save("specialisation_place", { p_id: id, p_programme: programmeId, p_students: ids(list) }, (n) => (id ? `${students(n)} placed` : `${students(n)} taken out`));
}

export type RuleInput = { courseId: number; sectionId: number | null; specialisationId: number | null; language: string };
export async function saveGroupRule(id: number | null, i: RuleInput): Promise<R> {
  if (!i.courseId) return { ok: false, error: "Choose the course." };
  return save("group_rule_save", { p_id: id, p: { programme_course_id: i.courseId, section_id: i.sectionId, specialisation_id: i.specialisationId, language: i.language.trim() || null } }, "Rule saved");
}
export async function removeGroupRule(id: number): Promise<R> { return save("group_rule_remove", { p_id: id }, "Rule removed"); }
export async function runGroupRules(): Promise<R> { return save("group_rules_run", {}, (n) => (n ? `${students(n)} placed` : "Nobody was waiting for a place")); }
export async function setLanguage(list: number[], language: string): Promise<R> {
  return save("language_set", { p_students: ids(list), p_language: language.trim() || null }, (n) => `${students(n)} changed`);
}

/** The students of a programme this year, with their specialisation or their language. */
export type PlaceRow = { student_id: number; name: string; admission_no: string; section: string; year_no: number; now: number | string | null; own_choice: boolean };
export async function studentsToPlace(programmeId: number, what: "specialisation" | "language"): Promise<{ ok: true; rows: PlaceRow[] } | { ok: false; error: string }> {
  const r = await call<(Omit<PlaceRow, "now"> & { specialisation_id?: number | null; language?: string | null })[]>(what === "language" ? "language_students" : "specialisation_students", { p_programme: programmeId }, "The students could not be read. Try again.");
  return r.ok ? { ok: true, rows: (r.data ?? []).map((x) => ({ student_id: x.student_id, name: x.name, admission_no: x.admission_no, section: x.section, year_no: x.year_no, own_choice: x.own_choice, now: x.specialisation_id ?? x.language ?? null })) } : r;
}
