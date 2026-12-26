"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

// Graduation (0480-0483): degree audit, clearance (no-dues), convocation. The database decides who may do what;
// these only pass the request on and turn refusals into plain sentences.
type Err = { ok: false; error: string };
type Done = { ok: true; message?: string } | Err;
const clean = (e: { message?: string; code?: string } | null, fallback: string) =>
  e?.message && e.code === "P0001" && e.message.length < 300 ? e.message
    : e?.code === "42501" || /row-level security/.test(e?.message ?? "") ? "Only the Registrar, the Controller of Examinations or the head can change this."
    : e?.code === "23505" ? "That already exists. Pick another name."
    : `${fallback} Try again; if it keeps failing, ask the Registrar (see Who to contact).`;

async function heSession() {
  const s = await getSession();
  return s && s.school.higherEd ? s : null;
}
const done = (msg?: string): Done => { revalidatePath("/dashboard/graduation"); return { ok: true, message: msg }; };

export type AuditRow = {
  student_id: number; full_name: string; admission_no: string; reg_no: string | null; programme_id: number | null; programme_code: string | null; degree_title: string | null;
  credits_earned: number; credits_required: number | null; cgpa: number | null; min_cgpa: number | null; backlogs: number;
  categories: { name: string; match: string; required: number; earned: number }[]; missing_courses: { course_id: number; code: string; name: string }[];
  extras: { id: number; label: string; met: boolean; note: string | null }[]; eligible: boolean; reasons: string[];
};
export type BoardRow = { student_id: number; full_name: string; admission_no: string; all_clear: boolean; dues: number;
  items: { id: number; dept_id: number; dept: string; status: "pending" | "clear" | "due"; amount: number | null; note: string | null; manual: boolean;
    /** where the department marks (0945): campustwin, ops, finance or placement; by = where this row was decided */
    home?: string; by?: string | null }[] };
export type RollRow = { entry_id: number; seat_no: number | null; student_id: number; full_name: string; admission_no: string; reg_no: string | null; programme_code: string | null;
  degree_title: string; division: string | null; cgpa: number | null; credits: number | null; rank: number | null; medal: string | null; attendance: string; graduated_at: string | null };

// ---------- degree audit ----------
export async function loadAudit(batchId: number): Promise<{ ok: true; rows: AuditRow[] } | Err> {
  if (!(await heSession())) return { ok: false, error: "Graduation is for colleges and universities." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("degree_audit" as never, { p_batch: batchId } as never);
  if (error) return { ok: false, error: clean(error, "Could not run the degree audit.") };
  return { ok: true, rows: (data ?? []) as unknown as AuditRow[] };
}

export async function createBatch(input: { programmeId: number; classId: number; yearId: number; name: string }): Promise<Done> {
  if (!(await heSession())) return { ok: false, error: "Graduation is for colleges and universities." };
  if (!input.name.trim()) return { ok: false, error: "Name the batch, for example 2023-27 B.Tech CSE." };
  const supabase = await createClient();
  const { error } = await supabase.schema("acad" as never).from("graduation_batch" as never).insert({ programme_id: input.programmeId, class_id: input.classId, academic_year_id: input.yearId, name: input.name.trim() } as never);
  if (error) return { ok: false, error: clean(error, "Could not add the batch.") };
  return done("Batch added.");
}

export async function setExtra(extraId: number, studentIds: number[], met: boolean, note: string): Promise<Done> {
  if (!studentIds.length) return { ok: false, error: "Tick the students first." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_grad_extra" as never, { p_extra: extraId, p_students: studentIds, p_met: met, p_note: note || null } as never);
  if (error) return { ok: false, error: clean(error, "Could not record the condition.") };
  return done(`Recorded for ${data} student${data === 1 ? "" : "s"}.`);
}

// ---------- rules ----------
export type RuleSet = {
  rule: { degree_title: string | null; total_credits: number | null; min_cgpa: number | null; no_backlogs: boolean; core_mandatory: boolean } | null;
  categories: { id: number; name: string; match: string; kinds: string[]; min_credits: number }[];
  courses: { id: number; course_id: number; code: string; name: string }[];
  extras: { id: number; label: string }[];
};
export async function loadRules(programmeId: number): Promise<({ ok: true } & RuleSet) | Err> {
  if (!(await heSession())) return { ok: false, error: "Graduation is for colleges and universities." };
  const supabase = await createClient();
  const [r, c, m, x] = await Promise.all([
    supabase.schema("acad" as never).from("graduation_rule" as never).select("degree_title, total_credits, min_cgpa, no_backlogs, core_mandatory").eq("programme_id", programmeId).maybeSingle(),
    supabase.schema("acad" as never).from("graduation_rule_category" as never).select("id, name, match, kinds, min_credits").eq("programme_id", programmeId).order("id"),
    supabase.schema("acad" as never).from("graduation_rule_course" as never).select("id, course_id, course:course_id(code, name)").eq("programme_id", programmeId),
    supabase.schema("acad" as never).from("graduation_rule_extra" as never).select("id, label").eq("programme_id", programmeId).order("id"),
  ]);
  const err = r.error ?? c.error ?? m.error ?? x.error;
  if (err) return { ok: false, error: clean(err, "Could not load the rules.") };
  return {
    ok: true,
    rule: (r.data ?? null) as unknown as RuleSet["rule"],
    categories: (c.data ?? []) as unknown as RuleSet["categories"],
    courses: ((m.data ?? []) as unknown as { id: number; course_id: number; course: { code: string; name: string } | null }[]).map((k) => ({ id: k.id, course_id: k.course_id, code: k.course?.code ?? "", name: k.course?.name ?? "" })),
    extras: (x.data ?? []) as unknown as RuleSet["extras"],
  };
}

export async function saveRule(programmeId: number, input: { degreeTitle: string; totalCredits: string; minCgpa: string; noBacklogs: boolean; coreMandatory: boolean }): Promise<Done> {
  const num = (v: string) => (v.trim() === "" ? null : Number(v));
  const total = num(input.totalCredits), cgpa = num(input.minCgpa);
  if ((total !== null && (!Number.isFinite(total) || total < 0)) || (cgpa !== null && (!Number.isFinite(cgpa) || cgpa < 0 || cgpa > 10))) return { ok: false, error: "Credits must be a number; CGPA between 0 and 10." };
  const supabase = await createClient();
  const { error } = await supabase.schema("acad" as never).from("graduation_rule" as never).upsert({ programme_id: programmeId, degree_title: input.degreeTitle.trim() || null, total_credits: total, min_cgpa: cgpa,
    no_backlogs: input.noBacklogs, core_mandatory: input.coreMandatory } as never, { onConflict: "programme_id" });
  if (error) return { ok: false, error: clean(error, "Could not save the rules.") };
  return done("Rules saved.");
}

export async function addCategory(programmeId: number, input: { name: string; match: "kinds" | "open" | "mooc"; kinds: string[]; minCredits: string }): Promise<Done> {
  const min = Number(input.minCredits);
  if (!input.name.trim()) return { ok: false, error: "Name the category, for example Core or Open elective." };
  if (!Number.isFinite(min) || min < 0) return { ok: false, error: "Give the credits needed as a number." };
  if (input.match === "kinds" && !input.kinds.length) return { ok: false, error: "Tick at least one course type." };
  const supabase = await createClient();
  const { error } = await supabase.schema("acad" as never).from("graduation_rule_category" as never).insert({ programme_id: programmeId, name: input.name.trim(), match: input.match, kinds: input.match === "kinds" ? input.kinds : [], min_credits: min } as never);
  if (error) return { ok: false, error: clean(error, "Could not add the category.") };
  return done();
}
export async function removeRulePart(table: "graduation_rule_category" | "graduation_rule_course" | "graduation_rule_extra", id: number): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.schema("acad" as never).from(table as never).delete().eq("id", id);
  if (error) return { ok: false, error: clean(error, "Could not remove it.") };
  return done();
}
export async function addRuleCourse(programmeId: number, courseId: number): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.schema("acad" as never).from("graduation_rule_course" as never).insert({ programme_id: programmeId, course_id: courseId } as never);
  if (error) return { ok: false, error: clean(error, "Could not add the course.") };
  return done();
}
export async function addExtra(programmeId: number, label: string): Promise<Done> {
  if (!label.trim()) return { ok: false, error: "Name the condition, for example Internship." };
  const supabase = await createClient();
  const { error } = await supabase.schema("acad" as never).from("graduation_rule_extra" as never).insert({ programme_id: programmeId, label: label.trim() } as never);
  if (error) return { ok: false, error: clean(error, "Could not add the condition.") };
  return done();
}

// ---------- clearance ----------
export type Dept = { id: number; code: string; name: string; source: string; access_types: string[]; active: boolean; sort: number; can_mark?: boolean; home?: string };
export async function loadClearance(batchId: number): Promise<{ ok: true; run: { id: number; status: string; closes_on: string | null; refreshed_at: string | null } | null; rows: BoardRow[]; depts: Dept[] } | Err> {
  if (!(await heSession())) return { ok: false, error: "Graduation is for colleges and universities." };
  const supabase = await createClient();
  const [{ data: run }, { data: depts }, { data: mine }, { data: homes }] = await Promise.all([
    supabase.schema("acad" as never).from("clearance_run" as never).select("id, status, closes_on, refreshed_at").eq("batch_id", batchId).maybeSingle(),
    supabase.schema("acad" as never).from("clearance_dept" as never).select("id, code, name, source, access_types, active, sort").order("sort").order("id"),
    supabase.rpc("clearance_my_depts" as never),
    supabase.rpc("clearance_dept_homes" as never),
  ]);
  const markable = new Set(((mine ?? []) as unknown as number[]).map(Number));
  const home = (homes ?? {}) as unknown as Record<string, string>;
  const deptRows = ((depts ?? []) as unknown as Dept[]).map((d) => ({ ...d, can_mark: markable.has(d.id), home: home[String(d.id)] ?? "campustwin" }));
  const r = run as unknown as { id: number; status: string; closes_on: string | null; refreshed_at: string | null } | null;
  if (!r) return { ok: true, run: null, rows: [], depts: deptRows };
  const { data, error } = await supabase.rpc("clearance_board" as never, { p_run: r.id } as never);
  if (error) return { ok: false, error: clean(error, "Could not load the clearance.") };
  return { ok: true, run: r, rows: (data ?? []) as unknown as BoardRow[], depts: deptRows };
}
export async function openClearance(batchId: number, closesOn: string, note: string): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("open_clearance" as never, { p_batch: batchId, p_closes_on: closesOn || null, p_note: note || null } as never);
  if (error) return { ok: false, error: clean(error, "Could not start the clearance.") };
  return done("Clearance started. Dues already on record are filled in.");
}
export async function refreshClearance(runId: number): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("refresh_clearance" as never, { p_run: runId } as never);
  if (error) return { ok: false, error: clean(error, "Could not check the dues again.") };
  return done("Checked again.");
}
export async function markClearance(itemIds: number[], status: "clear" | "due" | "automatic", amount: string, note: string): Promise<Done> {
  if (!itemIds.length) return { ok: false, error: "Tick the rows first." };
  const amt = amount.trim() === "" ? null : Number(amount);
  if (amt !== null && (!Number.isFinite(amt) || amt < 0)) return { ok: false, error: "The amount must be a number." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("mark_clearance" as never, { p_items: itemIds, p_status: status, p_amount: amt, p_note: note || null } as never);
  if (error) return { ok: false, error: clean(error, "Could not mark the rows.") };
  return done(`${data} row${data === 1 ? "" : "s"} marked.`);
}
export async function closeClearance(runId: number, reopen: boolean): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("close_clearance" as never, { p_run: runId, p_open: reopen } as never);
  if (error) return { ok: false, error: clean(error, "Could not change the clearance.") };
  return done(reopen ? "Clearance reopened." : "Clearance closed.");
}
export async function saveDept(input: { id: number | null; name: string; code: string; source: string; accessTypes: string[]; active: boolean }): Promise<Done> {
  if (!input.name.trim()) return { ok: false, error: "Name the department." };
  const supabase = await createClient();
  const row = { name: input.name.trim(), source: input.source, access_types: input.accessTypes, active: input.active };
  const { error } = input.id
    ? await supabase.schema("acad" as never).from("clearance_dept" as never).update(row as never).eq("id", input.id)
    : await supabase.schema("acad" as never).from("clearance_dept" as never).insert({ ...row, code: input.code.trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^[^a-z]+/, "").slice(0, 24) || "dept" } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the department.") };
  return done("Saved.");
}
export async function ensureDepts(): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ensure_clearance_depts" as never);
  if (error) return { ok: false, error: clean(error, "Could not add the departments.") };
  return done();
}

// ---------- convocation ----------
export async function createConvocation(input: { title: string; heldOn: string; venue: string; choiceUntil: string }): Promise<Done> {
  if (!input.title.trim() || !input.heldOn) return { ok: false, error: "Give the convocation a title and a date." };
  const supabase = await createClient();
  const { error } = await supabase.schema("acad" as never).from("convocation" as never).insert({ title: input.title.trim(), held_on: input.heldOn, venue: input.venue.trim() || null, choice_until: input.choiceUntil || null } as never);
  if (error) return { ok: false, error: clean(error, "Could not add the convocation.") };
  return done("Convocation added.");
}
export async function updateConvocation(id: number, patch: { status?: "draft" | "final"; medals?: number; medal_first_attempt?: boolean; distinction_cgpa?: number; first_cgpa?: number; second_cgpa?: number; choice_until?: string | null; venue?: string | null }): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.schema("acad" as never).from("convocation" as never).update(patch as never).eq("id", id);
  if (error) return { ok: false, error: clean(error, "Could not save the convocation.") };
  return done("Saved.");
}
// the final certificates (1082), numbered once each
export type DegreeCert = { id: number; entry_id: number; student_id: number; kind: "degree" | "diploma" | "certificate"; number: string; verify_token: string; issued_on: string; copies: number;
  snapshot: { name: string; admission_no: string | null; reg_no: string | null; programme: string | null; title: string; division: string | null; medal: string | null; held_on: string } };
export async function loadRoll(convId: number): Promise<{ ok: true; rows: RollRow[]; certs: DegreeCert[] } | Err> {
  const supabase = await createClient();
  const [{ data, error }, { data: certs }] = await Promise.all([supabase.rpc("convocation_roll" as never, { p_conv: convId } as never), supabase.rpc("degree_certificates" as never, { p_conv: convId } as never)]);
  if (error) return { ok: false, error: clean(error, "Could not load the roll.") };
  return { ok: true, rows: (data ?? []) as unknown as RollRow[], certs: (certs ?? []) as unknown as DegreeCert[] };
}
export async function issueDegrees(convId: number): Promise<Done> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("issue_degree_certificates" as never, { p_conv: convId } as never);
  if (error) return { ok: false, error: clean(error, "Could not issue the certificates.") };
  const j = data as unknown as { issued: number; by_university: number };
  if (!j.issued && j.by_university) return { ok: false, error: "The university awards the degree for these programmes." };
  return done(`${j.issued} ${j.issued === 1 ? "certificate" : "certificates"} issued.${j.by_university ? ` ${j.by_university} left to the university.` : ""}`);
}
export async function duplicateDegree(certId: number, reason: string): Promise<{ ok: true; copy: number } | Err> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("degree_duplicate" as never, { p_id: certId, p_reason: reason.trim() } as never);
  if (error) return { ok: false, error: clean(error, "Could not issue the duplicate.") };
  return { ok: true, copy: Number(data) };
}
/** What the print carries: the institution, its logo and the two who sign. */
export async function degreePrint(): Promise<{ school: string; logo: string | null; signers: { title: string; name: string | null }[]; verifyBase: string } | null> {
  const session = await getSession();
  if (!session) return null;
  const supabase = await createClient();
  const [{ data: coe }, { data: head }] = await Promise.all([supabase.rpc("signatory" as never, { p_type: "exams_head" } as never), supabase.rpc("signatory" as never, { p_type: "head" } as never)]);
  const who = (d: unknown, title: string) => { const r = ((d ?? []) as { title: string; name: string }[])[0]; return { title: r?.title ?? title, name: r?.name ?? null }; };
  return { school: session.school.name, logo: session.school.logoUrl, signers: [who(coe, "Controller of Examinations"), who(head, "Principal")],
    verifyBase: `https://verify${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}/verify/` };
}
export async function buildRoll(convId: number, batchId: number): Promise<Done> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("build_convocation_roll" as never, { p_conv: convId, p_batch: batchId } as never);
  if (error) return { ok: false, error: clean(error, "Could not build the roll.") };
  const j = data as { added: number; removed: number; elsewhere: number; on_roll: number };
  return done(`${j.added} added, ${j.removed} removed; ${j.on_roll} on the roll.${j.elsewhere ? ` ${j.elsewhere} already on another convocation's roll.` : ""}`);
}
export async function editEntry(entryId: number, degreeTitle: string, division: string, remove = false): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_convocation_entry" as never, { p_entry: entryId, p_degree_title: degreeTitle, p_division: division || null, p_remove: remove } as never);
  if (error) return { ok: false, error: clean(error, "Could not change the row.") };
  return done(remove ? "Taken off the roll." : "Saved.");
}
export async function markGraduated(convId: number): Promise<Done> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("mark_convocation_graduated" as never, { p_conv: convId } as never);
  if (error) return { ok: false, error: clean(error, "Could not mark the students graduated.") };
  return done(`${data} student${data === 1 ? "" : "s"} marked graduated.`);
}
export async function chooseAttendance(entryId: number, choice: "in_person" | "in_absentia"): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_convocation_attendance" as never, { p_entry: entryId, p_choice: choice } as never);
  if (error) return { ok: false, error: clean(error, "Could not save your choice.") };
  return done("Your choice is saved.");
}

// ---------- late joiners: lateral entry and credit transfer (0940) ----------
export type EntryRow = { student_id: number; kind: "lateral" | "transfer"; entry_semester: number; came_from: string | null; student: { full_name: string; admission_no: string; photo_path?: string | null; gender?: string | null } | null };
export type LateralRule = { id: number; entry_semester: number; exempt_credits: number | null };
export type TransferRow = { id: number; title: string; credits: number; grade: string | null; from_institution: string | null; course: { code: string } | null; student: { full_name: string; admission_no: string; photo_path?: string | null; gender?: string | null } | null };
/** 0943: counts in credits / CGPA; 0955: which credit category bridge courses fill (null = none), and whether they are in the semester SGPA */
export type BridgeSetting = { in_credits: boolean; in_cgpa: boolean; fill_category_id: number | null; in_sgpa: boolean };
export type EntrySet = { entries: EntryRow[]; rules: LateralRule[]; auto: Record<number, number>; bridges: { id: number; course_id: number; code: string; name: string }[]; bridgeSetting: BridgeSetting;
  /** the programme's course-type and open elective categories a bridge course may fill */
  categories: { id: number; name: string }[]; transfers: TransferRow[] };

export async function loadEntries(programmeId: number): Promise<({ ok: true } & EntrySet) | Err> {
  if (!(await heSession())) return { ok: false, error: "Lateral entry is for colleges and universities." };
  const supabase = await createClient();
  const acadDb = supabase.schema("acad" as never);
  const [e, r, b, t, bs, gc] = await Promise.all([
    acadDb.from("student_entry" as never).select("student_id, kind, entry_semester, came_from").order("set_at", { ascending: false }).limit(1000),
    acadDb.from("lateral_rule" as never).select("id, entry_semester, exempt_credits").eq("programme_id", programmeId).order("entry_semester"),
    acadDb.from("bridge_course" as never).select("id, course_id, course:course_id(code, name)").eq("programme_id", programmeId),
    acadDb.from("credit_transfer" as never).select("id, student_id, title, credits, grade, from_institution, course:course_id(code)").order("added_at", { ascending: false }).limit(500),
    // whether bridge courses count (0943, 0955); no row = no, no, no category, in SGPA
    acadDb.from("bridge_setting" as never).select("in_credits, in_cgpa, fill_category_id, in_sgpa").eq("programme_id", programmeId).maybeSingle(),
    acadDb.from("graduation_rule_category" as never).select("id, name").eq("programme_id", programmeId).in("match", ["kinds", "open"]).order("id"),
  ]);
  const err = e.error ?? r.error ?? b.error ?? t.error ?? bs.error ?? gc.error;
  if (err) return { ok: false, error: clean(err, "Could not load lateral entry.") };
  // names of the students (student is in the core schema)
  const ids = [...new Set([...((e.data ?? []) as unknown as { student_id: number }[]).map((x) => x.student_id), ...((t.data ?? []) as unknown as { student_id: number }[]).map((x) => x.student_id)])];
  const { data: st } = ids.length ? await supabase.from("student").select("id, full_name, admission_no, photo_path, gender").in("id", ids) : { data: [] };
  const byId = new Map(((st ?? []) as { id: number; full_name: string; admission_no: string; photo_path: string | null; gender: string | null }[]).map((s) => [s.id, { full_name: s.full_name, admission_no: s.admission_no, photo_path: s.photo_path, gender: s.gender }]));
  const rules = (r.data ?? []) as unknown as LateralRule[];
  // the automatic exemption for the usual entry semester (3) and for each semester that has a rule
  const sems = [...new Set([3, ...rules.map((x) => x.entry_semester)])];
  const auto: Record<number, number> = {};
  await Promise.all(sems.map(async (s) => { const { data } = await supabase.rpc("lateral_auto_credits" as never, { p_programme: programmeId, p_entry_semester: s } as never); auto[s] = Number(data ?? 0); }));
  return {
    ok: true,
    entries: ((e.data ?? []) as unknown as Omit<EntryRow, "student">[]).map((x) => ({ ...x, student: byId.get(x.student_id) ?? null })),
    rules, auto,
    bridges: ((b.data ?? []) as unknown as { id: number; course_id: number; course: { code: string; name: string } | null }[]).map((x) => ({ id: x.id, course_id: x.course_id, code: x.course?.code ?? "", name: x.course?.name ?? "" })),
    bridgeSetting: (bs.data as unknown as BridgeSetting | null) ?? { in_credits: false, in_cgpa: false, fill_category_id: null, in_sgpa: true },
    categories: (gc.data ?? []) as unknown as { id: number; name: string }[],
    transfers: ((t.data ?? []) as unknown as (Omit<TransferRow, "student"> & { student_id: number })[]).map((x) => ({ ...x, student: byId.get(x.student_id) ?? null })),
  };
}

// Paste: one student per line, "admission no, lateral | transfer | regular, semester joined, came from".
export async function saveEntries(text: string): Promise<Done> {
  const rows = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const [admission_no = "", kind = "lateral", entry_semester = "", came_from = ""] = l.split(/\s*[,\t;]\s*/);
    return { admission_no, kind: kind.toLowerCase(), entry_semester, came_from };
  });
  if (!rows.length) return { ok: false, error: "Paste at least one line: admission no, lateral, 3." };
  if (rows.length > 2000) return { ok: false, error: "At most 2,000 lines at a time." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_student_entries" as never, { p_rows: rows } as never);
  if (error) return { ok: false, error: clean(error, "Could not save.") };
  const d = data as unknown as { saved: number; errors: string[] };
  revalidatePath("/dashboard/graduation");
  if (d.errors.length) return { ok: false, error: `Saved ${d.saved}. ${d.errors.slice(0, 5).join(". ")}${d.errors.length > 5 ? ` and ${d.errors.length - 5} more` : ""}.` };
  return { ok: true, message: `Saved ${d.saved}.` };
}

export async function saveLateralRule(programmeId: number, entrySemester: number, exempt: string): Promise<Done> {
  const v = exempt.trim() === "" ? null : Number(exempt);
  if (v !== null && (!Number.isFinite(v) || v < 0)) return { ok: false, error: "Credits must be a number, or blank for automatic." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_lateral_rule" as never, { p_programme: programmeId, p_entry_semester: entrySemester, p_exempt_credits: v } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the rule.") };
  return done("Saved.");
}
export async function removeLateralRule(id: number): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_lateral_rule" as never, { p_id: id } as never);
  if (error) return { ok: false, error: clean(error, "Could not remove it.") };
  return done();
}
export async function setBridgeCourse(programmeId: number, courseId: number, on: boolean): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_bridge_course" as never, { p_programme: programmeId, p_course: courseId, p_on: on } as never);
  if (error) return { ok: false, error: clean(error, "Could not change the bridge course.") };
  return done();
}
export async function saveBridgeSetting(programmeId: number, setting: BridgeSetting): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_bridge_setting" as never, { p_programme: programmeId, p_in_credits: setting.in_credits, p_in_cgpa: setting.in_cgpa,
    p_fill_category: setting.fill_category_id, p_in_sgpa: setting.in_sgpa } as never);
  if (error) return { ok: false, error: clean(error, "Could not save.") };
  return done("Saved.");
}
export async function addTransfer(input: { admissionNo: string; title: string; credits: string; courseId: number | null; grade: string; from: string }): Promise<Done> {
  const credits = Number(input.credits);
  if (!input.admissionNo.trim() || !input.title.trim()) return { ok: false, error: "Give the admission no and the course they passed elsewhere." };
  if (!Number.isFinite(credits) || credits <= 0) return { ok: false, error: "Credits must be a number above 0." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_credit_transfer" as never, { p_admission_no: input.admissionNo.trim(), p_title: input.title.trim(), p_credits: credits,
    p_course: input.courseId || null, p_grade: input.grade.trim() || null, p_from: input.from.trim() || null } as never);
  if (error) return { ok: false, error: clean(error, "Could not add the credits.") };
  return done("Added.");
}
export async function removeTransfer(id: number): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_credit_transfer" as never, { p_id: id } as never);
  if (error) return { ok: false, error: clean(error, "Could not remove it.") };
  return done();
}
