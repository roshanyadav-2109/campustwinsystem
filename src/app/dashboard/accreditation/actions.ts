"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { attachRows, exam } from "@/lib/exam-db";
import { getSession } from "@/lib/session";

// Accreditation (0270): programme outcomes, course outcomes, the CO-PO mapping, CO tags on tests,
// attainment, and the institution's accreditation settings. The database decides who may do what.
type R = { ok: true; message?: string } | { ok: false; error: string };
const clean = (e: { message?: string; code?: string } | null, fallback: string) =>
  e?.message && e.code === "P0001" && e.message.length < 300 ? e.message
    : e?.code === "42501" || /row-level security/.test(e?.message ?? "") ? "Only the IQAC, the head, or this course's teachers can change this."
    : e?.code === "23505" ? "That code is already used. Pick another (PO1, PO2, CO1...)."
    : `${fallback} Try again; if it keeps failing, ask your IQAC coordinator (see Who to contact).`;

async function higherEd() {
  const s = await getSession();
  return s && s.school.higherEd ? s : null;
}

export type Po = { id: number; kind: "po" | "pso"; code: string; statement: string; mapped_cos?: number; measured_cos?: number; attainment?: number | null };
export type Co = { co_id: number; code: string; statement: string; bloom: string | null; tests: number; students: number; reached: number; pct: number | null; level: number | null;
  indirect: number | null; answers: number; final: number | null; target: number; met: boolean | null; open_actions: number };
export type Test = { id: number; name: string; max_marks: number; section: string; on: string | null; cos: number[] };
export type CourseData = { cos: Co[]; programmes: { id: number; code: string; pos: Po[] }[]; map: { co_id: number; po_id: number; level: number }[]; tests: Test[]; target: number };

export async function loadProgramme(programmeId: number): Promise<{ ok: true; pos: Po[] } | { ok: false; error: string }> {
  if (!(await higherEd())) return { ok: false, error: "Accreditation is for colleges and universities." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("programme_po_attainment" as never, { p_programme: programmeId } as never);
  if (error) return { ok: false, error: clean(error, "Could not load the programme outcomes.") };
  return { ok: true, pos: ((data ?? []) as unknown as { po_id: number; kind: "po" | "pso"; code: string; statement: string; mapped_cos: number; measured_cos: number; attainment: number | null }[])
    .map((p) => ({ id: p.po_id, kind: p.kind, code: p.code, statement: p.statement, mapped_cos: p.mapped_cos, measured_cos: p.measured_cos, attainment: p.attainment })) };
}

export async function loadCourse(courseId: number): Promise<({ ok: true } & CourseData) | { ok: false; error: string }> {
  const session = await higherEd();
  if (!session) return { ok: false, error: "Accreditation is for colleges and universities." };
  const supabase = await createClient();
  // 0491: direct (tags, question marks, rubrics), indirect (course-exit survey), final and target
  const { data: cos, error } = await supabase.rpc("obe_course_attainment" as never, { p_course: courseId } as never);
  if (error) return { ok: false, error: clean(error, "Could not load the course outcomes.") };
  const coList = ((cos ?? []) as unknown as (Omit<Co, "tests" | "level"> & { measures: number; direct: number | null })[])
    .map(({ measures, direct, ...c }) => ({ ...c, tests: measures, level: direct }));
  const [{ data: pcs }, { data: year }, { data: sch }] = await Promise.all([
    supabase.schema("acad" as never).from("programme_course" as never).select("programme_id").eq("course_id", courseId),
    supabase.from("academic_year").select("id").eq("is_current", true).maybeSingle(),
    supabase.from("school").select("obe_target_percent" as "id").eq("id", session.schoolId).maybeSingle(),
  ]);
  const progIds = [...new Set(((pcs ?? []) as unknown as { programme_id: number }[]).map((p) => p.programme_id))];
  const coIds = coList.map((c) => c.co_id);
  const [{ data: pos }, { data: map }, { data: subj }, { data: progRows }] = await Promise.all([
    progIds.length ? supabase.schema("acad" as never).from("programme_outcome" as never).select("id, programme_id, kind, code, statement").in("programme_id", progIds).order("kind").order("sort").order("code") : Promise.resolve({ data: [] }),
    coIds.length ? supabase.schema("acad" as never).from("co_po_map" as never).select("co_id, po_id, level").in("co_id", coIds) : Promise.resolve({ data: [] }),
    supabase.from("subject").select("id").eq("course_id" as never, courseId as never),
    progIds.length ? supabase.from("programme" as never).select("id, code").in("id", progIds) : Promise.resolve({ data: [] }),
  ]);
  const progById = new Map(((progRows ?? []) as unknown as { id: number; code: string }[]).map((p) => [p.id, p]));
  const progs = progIds.map((id) => progById.get(id)).filter((p): p is { id: number; code: string } => !!p);
  const subjIds = ((subj ?? []) as { id: number }[]).map((s) => s.id);
  const yearId = (year as { id: number } | null)?.id;
  const { data: tests } = subjIds.length && yearId
    ? await exam(supabase).from("assessment").select("id, name, max_marks, assessed_on, section_id").in("subject_id", subjIds).eq("academic_year_id", yearId).order("assessed_on", { ascending: true }).limit(200)
    : { data: [] };
  const testRows = (tests ?? []) as unknown as { id: number; name: string; max_marks: number; assessed_on: string | null; section: { name: string; class: { name: string } | null } | null }[];
  await attachRows(supabase, testRows, "section_id", "section", "section", "name, class:class_id(name)");
  const { data: tags } = testRows.length ? await exam(supabase).from("assessment_co" as never).select("assessment_id, co_id").in("assessment_id", testRows.map((t) => t.id)) : { data: [] };
  const tagRows = (tags ?? []) as unknown as { assessment_id: number; co_id: number }[];
  const posRows = (pos ?? []) as unknown as (Po & { programme_id: number })[];
  return {
    ok: true,
    cos: coList,
    programmes: progs.map((p) => ({ id: p.id, code: p.code, pos: posRows.filter((x) => x.programme_id === p.id) })),
    map: (map ?? []) as unknown as CourseData["map"],
    tests: testRows.map((t) => ({ id: t.id, name: t.name, max_marks: Number(t.max_marks), on: t.assessed_on, section: t.section ? `${t.section.class?.name ?? ""}-${t.section.name}` : "", cos: tagRows.filter((g) => g.assessment_id === t.id).map((g) => g.co_id) })),
    target: Number((sch as { obe_target_percent?: number } | null)?.obe_target_percent ?? 60),
  };
}

export async function savePo(programmeId: number, kind: "po" | "pso", code: string, statement: string): Promise<R> {
  if (!(await higherEd())) return { ok: false, error: "Accreditation is for colleges and universities." };
  if (!code.trim() || statement.trim().length < 3) return { ok: false, error: "Give a code (PO1) and the outcome statement." };
  const supabase = await createClient();
  const { error } = await supabase.schema("acad" as never).from("programme_outcome" as never).insert({ programme_id: programmeId, kind, code: code.trim().toUpperCase(), statement: statement.trim() } as never);
  return error ? { ok: false, error: clean(error, "Could not save the outcome.") } : { ok: true, message: "Outcome added." };
}

export async function deletePo(id: number): Promise<R> {
  if (!(await higherEd())) return { ok: false, error: "Accreditation is for colleges and universities." };
  const supabase = await createClient();
  const { error, count } = await supabase.schema("acad" as never).from("programme_outcome" as never).delete({ count: "exact" }).eq("id", id);
  if (error) return { ok: false, error: clean(error, "Could not remove the outcome.") };
  return count ? { ok: true, message: "Outcome removed." } : { ok: false, error: "Only the IQAC, the head, the HoD or the programme coordinator can remove programme outcomes." };
}

export async function saveCo(courseId: number, code: string, statement: string, bloom: string | null): Promise<R> {
  if (!(await higherEd())) return { ok: false, error: "Accreditation is for colleges and universities." };
  if (!code.trim() || statement.trim().length < 3) return { ok: false, error: "Give a code (CO1) and the outcome statement." };
  const supabase = await createClient();
  const { error } = await supabase.schema("acad" as never).from("course_outcome" as never).insert({ course_id: courseId, code: code.trim().toUpperCase(), statement: statement.trim(), bloom: bloom || null } as never);
  return error ? { ok: false, error: clean(error, "Could not save the outcome.") } : { ok: true, message: "Course outcome added." };
}

export async function deleteCo(id: number): Promise<R> {
  if (!(await higherEd())) return { ok: false, error: "Accreditation is for colleges and universities." };
  const supabase = await createClient();
  const { error, count } = await supabase.schema("acad" as never).from("course_outcome" as never).delete({ count: "exact" }).eq("id", id);
  if (error) return { ok: false, error: clean(error, "Could not remove the outcome.") };
  return count ? { ok: true, message: "Course outcome removed." } : { ok: false, error: "Only the IQAC, the head, or this course's teachers can remove its outcomes." };
}

// level 0 removes the link
export async function setMapping(coId: number, poId: number, level: number): Promise<R> {
  if (!(await higherEd())) return { ok: false, error: "Accreditation is for colleges and universities." };
  const supabase = await createClient();
  const { error } = level === 0
    ? await supabase.schema("acad" as never).from("co_po_map" as never).delete().eq("co_id", coId).eq("po_id", poId)
    : await supabase.schema("acad" as never).from("co_po_map" as never).upsert({ co_id: coId, po_id: poId, level } as never, { onConflict: "co_id,po_id" });
  return error ? { ok: false, error: clean(error, "Could not save the mapping.") } : { ok: true };
}

export async function setTag(assessmentId: number, coId: number, on: boolean): Promise<R> {
  if (!(await higherEd())) return { ok: false, error: "Accreditation is for colleges and universities." };
  const supabase = await createClient();
  const { error } = on
    ? await exam(supabase).from("assessment_co" as never).upsert({ assessment_id: assessmentId, co_id: coId } as never, { onConflict: "assessment_id,co_id" })
    : await exam(supabase).from("assessment_co" as never).delete().eq("assessment_id", assessmentId).eq("co_id", coId);
  return error ? { ok: false, error: clean(error, "Could not tag the test.") } : { ok: true };
}

export async function saveAccreditationSettings(registrar: boolean, target: number): Promise<R> {
  if (!(await higherEd())) return { ok: false, error: "Accreditation is for colleges and universities." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_accreditation_settings" as never, { p_registrar: registrar, p_target: target } as never);
  return error ? { ok: false, error: clean(error, "Could not save the settings.") } : { ok: true, message: "Saved. A Registrar sees the change at their next page load." };
}

// vision and mission of the institution and its departments (1105): everyone may read; the database decides who writes
export type VisionRow = { department_id: number | null; name: string; vision: string | null; mission: string | null; can: boolean };
export async function visions(): Promise<VisionRow[]> {
  const s = await getSession();
  if (!s?.school.higherEd) return [];
  const supabase = await createClient();
  const [{ data: v }, { data: d }] = await Promise.all([
    supabase.schema("acad" as never).from("vision_mission" as never).select("department_id, vision, mission"),
    supabase.from("department" as never).select("id, name").order("name")]);
  const was = new Map(((v ?? []) as unknown as { department_id: number | null; vision: string; mission: string }[]).map((x) => [x.department_id, x]));
  const places = [{ id: null as number | null, name: s.school.name }, ...((d ?? []) as unknown as { id: number; name: string }[])];
  const all = (await supabase.rpc("can_write_vision" as never, { p_department: null } as never)).data as unknown as boolean;
  const can = all ? places.map(() => true) : await Promise.all(places.map(async (p) => p.id != null && (await supabase.rpc("can_write_vision" as never, { p_department: p.id } as never)).data === true));
  return places.map((p, i) => ({ department_id: p.id, name: p.name, vision: was.get(p.id)?.vision ?? null, mission: was.get(p.id)?.mission ?? null, can: can[i] }));
}
export async function saveVision(departmentId: number | null, vision: string, mission: string): Promise<{ ok: true; message?: string } | { ok: false; error: string }> {
  const { error } = await (await createClient()).rpc("save_vision" as never, { p_department: departmentId, p_vision: vision, p_mission: mission } as never);
  if (error) return { ok: false, error: error.message.length < 140 ? error.message : "Could not save. Try again." };
  revalidatePath("/dashboard/accreditation"); revalidatePath("/dashboard/outcomes");
  return { ok: true, message: "Saved." };
}
