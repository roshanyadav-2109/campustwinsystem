"use server";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

// OBE in depth (0490-0492): question-wise marks, rubrics, surveys, targets, action plans and the data behind
// the NAAC / NBA exports. Every rule is in the database; these only pass calls through and tidy errors.
type R<T = undefined> = ({ ok: true; message?: string } & (T extends undefined ? object : { data: T })) | { ok: false; error: string };
type DbErr = { message?: string; code?: string } | null;
const clean = (e: DbErr, fallback: string) =>
  e?.message && e.code === "P0001" && e.message.length < 300 ? e.message
    : e?.code === "42501" || /row-level security|permission denied/.test(e?.message ?? "") ? "You can't change this. Ask your IQAC coordinator (see Who to contact)."
    : `${fallback} Try again; if it keeps failing, ask your IQAC coordinator (see Who to contact).`;
const NOT_HE = { ok: false as const, error: "Outcome-based education is for colleges and universities." };

async function db() {
  const s = await getSession();
  if (!s || !s.school.higherEd) return null;
  return createClient();
}
async function rpc<T>(name: string, args: Record<string, unknown>, fallback: string): Promise<R<T>> {
  const supabase = await db();
  if (!supabase) return NOT_HE;
  const { data, error } = await supabase.rpc(name as never, args as never);
  if (error) return { ok: false, error: clean(error, fallback) };
  return { ok: true, data: data as T } as R<T>;
}

// ---- attainment --------------------------------------------------------------------------------
export type CoRow = { co_id: number; code: string; statement: string; bloom: string | null; measures: number; students: number; reached: number; pct: number | null;
  direct: number | null; indirect: number | null; answers: number; final: number | null; target: number; met: boolean | null; open_actions: number };
export type PoRow = { po_id: number; kind: "po" | "pso"; code: string; statement: string; mapped_cos: number; measured_cos: number; direct: number | null;
  indirect: number | null; answers: number; final: number | null; target: number; met: boolean | null; open_actions: number };
export type ProgCo = { course_id: number; course_code: string; course_name: string; semester_no: number | null; co_id: number; co_code: string; statement: string;
  measures: number; direct: number | null; indirect: number | null; final: number | null; target: number; met: boolean | null };
export type MatrixCell = { course_id: number; course_code: string; course_name: string; semester_no: number | null; po_id: number; po_code: string; strength: number };

export async function courseAttainment(courseId: number) {
  return rpc<CoRow[]>("obe_course_attainment", { p_course: courseId }, "Could not load attainment.");
}
export async function programmeObe(programmeId: number): Promise<R<{ pos: PoRow[]; cos: ProgCo[]; matrix: MatrixCell[] }>> {
  const supabase = await db();
  if (!supabase) return NOT_HE;
  const [a, b, c] = await Promise.all([
    supabase.rpc("obe_programme_attainment" as never, { p_programme: programmeId } as never),
    supabase.rpc("obe_programme_cos" as never, { p_programme: programmeId } as never),
    supabase.rpc("obe_programme_matrix" as never, { p_programme: programmeId } as never),
  ]);
  const e = a.error ?? b.error ?? c.error;
  if (e) return { ok: false, error: clean(e, "Could not load the programme.") };
  return { ok: true, data: { pos: (a.data ?? []) as unknown as PoRow[], cos: (b.data ?? []) as unknown as ProgCo[], matrix: (c.data ?? []) as unknown as MatrixCell[] } };
}
export async function setTarget(kind: "co" | "po", id: number, level: number | null) {
  if (level != null && (!Number.isFinite(level) || level < 0 || level > 3)) return { ok: false as const, error: "The target level is from 0 to 3." };
  return rpc("obe_set_target", { p_kind: kind, p_id: id, p_level: level }, "Could not save the target.");
}
export async function saveObeSettings(weight: number, target: number) {
  return rpc("obe_set_settings", { p_direct_weight: weight, p_target_level: target }, "Could not save the settings.");
}
export async function obeSummary() {
  return rpc<Record<string, unknown> | null>("obe_summary", {}, "Could not load the summary.");
}

// ---- question-wise marks -------------------------------------------------------------------------
export type Sheet = { id: number; name: string; max_marks: number; subject: string; section: string; course_id: number; can_edit: boolean;
  cos: { id: number; code: string }[]; parts: { id: number; label: string; max_marks: number; co_id: number | null }[];
  students: { id: number; name: string; roll: number | null; no: string; total: number | null; absent: boolean; exempt: boolean; parts: Record<string, number> }[] };
export async function loadSheet(assessmentId: number) {
  return rpc<Sheet>("obe_assessment_sheet", { p_assessment: assessmentId }, "Could not load the test.");
}
export async function saveParts(assessmentId: number, parts: { id?: number; label: string; max_marks: number; co_id: number | null }[]) {
  return rpc<number>("obe_save_parts", { p_assessment: assessmentId, p_parts: parts }, "Could not save the questions.");
}
export async function savePartMarks(rows: { part_id: number; student_id: number; marks?: number | null; level?: number | null }[]) {
  if (rows.length > 6000) return { ok: false as const, error: "Save at most 6000 marks at a time." };
  return rpc<number>("obe_save_part_marks", { p_rows: rows }, "Could not save the marks.");
}

// ---- rubrics ----------------------------------------------------------------------------------------
export type Pair = { section_id: number; subject_id: number; label: string; mine: boolean };
export type RubricRow = { id: number; title: string; kind: string; section_id: number; subject_id: number };
export type RubricSheet = { id: number; title: string; kind: string; levels: string[]; homework_id: number | null; section_id: number; subject_id: number; subject: string; section: string;
  course_id: number; can_edit: boolean; cos: { id: number; code: string }[]; criteria: { id: number; label: string; description: string | null; max_marks: number; co_id: number | null }[];
  students: { id: number; name: string; roll: number | null; no: string; levels: Record<string, number> }[] };
export async function coursePairs(courseId: number) {
  return rpc<Pair[]>("obe_course_pairs", { p_course: courseId }, "Could not load the sections.");
}
export async function courseRubrics(courseId: number): Promise<R<RubricRow[]>> {
  const supabase = await db();
  if (!supabase) return NOT_HE;
  // rubrics live in acad, subjects in public: the course's subjects first, then their rubrics
  const { data: subj, error: sErr } = await supabase.from("subject").select("id").eq("course_id" as never, courseId as never);
  if (sErr) return { ok: false, error: clean(sErr, "Could not load the rubrics.") };
  const subjIds = ((subj ?? []) as { id: number }[]).map((x) => x.id);
  if (!subjIds.length) return { ok: true, data: [] };
  const { data, error } = await supabase.schema("acad" as never).from("obe_rubric" as never).select("id, title, kind, section_id, subject_id")
    .in("subject_id", subjIds).order("created_at", { ascending: false }).limit(200);
  if (error) return { ok: false, error: clean(error, "Could not load the rubrics.") };
  return { ok: true, data: (data ?? []) as unknown as RubricRow[] };
}
export async function rubricSheet(id: number) {
  return rpc<RubricSheet>("obe_rubric_sheet", { p_id: id }, "Could not load the rubric.");
}
export async function saveRubric(id: number | null, body: { section_id?: number; subject_id?: number; title: string; kind: string; levels: string[];
  criteria: { id?: number; label: string; description?: string | null; max_marks: number; co_id: number | null }[] }) {
  return rpc<number>("obe_save_rubric", { p_id: id, p: body }, "Could not save the rubric.");
}
export async function deleteRubric(id: number) {
  return rpc("obe_delete_rubric", { p_id: id }, "Could not remove the rubric.");
}

// ---- surveys --------------------------------------------------------------------------------------
export type SurveyKind = "course_exit" | "programme_exit" | "alumni" | "employer";
export type SurveyRow = { id: number; kind: SurveyKind; course_id: number | null; programme_id: number | null; target: string; title: string; status: "draft" | "open" | "closed";
  scale_max: number; closes_at: string | null; link_token: string | null; items: number; responses: number; asked: number | null; answered: number | null;
  invites: number; invites_used: number; can_edit: boolean };
export type SurveyResult = { item_id: number; seq: number; prompt: string; co_id: number | null; po_id: number | null; answers: number; average: number | null; level: number | null; spread: number[] };
export type SurveyItem = { id: number; seq: number; prompt: string; co_id: number | null; po_id: number | null };
export async function listSurveys() {
  return rpc<SurveyRow[]>("obe_surveys", {}, "Could not load the surveys.");
}
export async function surveyItems(id: number): Promise<R<SurveyItem[]>> {
  const supabase = await db();
  if (!supabase) return NOT_HE;
  const { data, error } = await supabase.schema("acad" as never).from("obe_survey_item" as never).select("id, seq, prompt, co_id, po_id").eq("survey_id", id).order("seq");
  if (error) return { ok: false, error: clean(error, "Could not load the questions.") };
  return { ok: true, data: (data ?? []) as unknown as SurveyItem[] };
}
export async function saveSurvey(id: number | null, body: { kind?: SurveyKind; course_id?: number | null; programme_id?: number | null; title: string; scale_max?: number; closes_at?: string | null }) {
  return rpc<number>("obe_save_survey", { p_id: id, p: body }, "Could not save the survey.");
}
export async function setSurveyStatus(id: number, status: "open" | "closed" | "draft") {
  return rpc<string | null>("obe_survey_status", { p_id: id, p_status: status }, "Could not change the survey.");
}
export async function deleteSurvey(id: number) {
  return rpc("obe_delete_survey", { p_id: id }, "Could not remove the survey.");
}
export async function makeInvites(id: number, labels: string[]) {
  const list = labels.map((l) => l.trim().slice(0, 120)).filter((l, i, a) => l === "" || a.indexOf(l) === i).slice(0, 500);
  if (!list.length) return { ok: false as const, error: "Give at least one name or address, one per line." };
  return rpc<{ id: number; token: string; label: string | null }[]>("obe_make_invites", { p_id: id, p_labels: list }, "Could not make the invite links.");
}
export async function importResponses(id: number, rows: { name?: string; organisation?: string; ratings: Record<string, number | null> }[]) {
  if (!rows.length || rows.length > 2000) return { ok: false as const, error: "Import 1 to 2000 rows at a time." };
  return rpc<number>("obe_import_responses", { p_id: id, p_rows: rows }, "Could not import the answers.");
}
export async function surveyResults(id: number) {
  return rpc<SurveyResult[]>("obe_survey_results", { p_id: id }, "Could not load the results.");
}

// ---- action plans --------------------------------------------------------------------------------
export type ActionRow = { id: number; co_id: number | null; po_id: number | null; attained: number | null; target: number | null; action: string;
  owner_staff_id: number | null; due_on: string | null; status: "open" | "done" | "dropped"; outcome: string | null; created_at: string; closed_at: string | null };
export async function listActions(ids: { co?: number[]; po?: number[] }): Promise<R<ActionRow[]>> {
  const supabase = await db();
  if (!supabase) return NOT_HE;
  const cols = "id, co_id, po_id, attained, target, action, owner_staff_id, due_on, status, outcome, created_at, closed_at";
  const q = supabase.schema("acad" as never).from("obe_action" as never).select(cols).order("created_at", { ascending: false }).limit(500);
  const { data, error } = ids.co?.length ? await q.in("co_id", ids.co) : ids.po?.length ? await q.in("po_id", ids.po) : { data: [], error: null };
  if (error) return { ok: false, error: clean(error, "Could not load the action plans.") };
  return { ok: true, data: (data ?? []) as unknown as ActionRow[] };
}
export async function saveAction(id: number | null, body: { co_id?: number; po_id?: number; attained?: number | null; target?: number | null; action?: string;
  owner_staff_id?: number | null; due_on?: string | null; status?: string; outcome?: string | null }) {
  return rpc<number>("obe_save_action", { p_id: id, p: body }, "Could not save the action.");
}
export async function deleteAction(id: number) {
  return rpc("obe_delete_action", { p_id: id }, "Could not remove the action.");
}
export async function staffList(): Promise<R<{ id: number; name: string }[]>> {
  const supabase = await db();
  if (!supabase) return NOT_HE;
  const { data, error } = await supabase.from("staff").select("id, full_name").is("left_on" as never, null).order("full_name").limit(1000);
  if (error) return { ok: false, error: clean(error, "Could not load staff.") };
  return { ok: true, data: ((data ?? []) as { id: number; full_name: string }[]).map((s) => ({ id: s.id, name: s.full_name })) };
}
