"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSetupRoles, erpHandles } from "@/lib/setup-roles";

type R = { ok: true; message?: string } | { ok: false; error: string };
const PATH = "/dashboard/settings/positions";
const clean = (e: { message: string }, f: string) => (e.message.length < 160 && !e.message.includes("violates") ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);
// titles and faculties: the IT coordinator (0272); with none, the office or the head
async function titlesDenied(): Promise<string | null> {
  const r = await getSetupRoles();
  return r.titles ? null : r.erp_here ? erpHandles(r, "titles and faculties") : "Only the office or the head can change titles.";
}
const ACCESS_TYPES = ["governing", "head", "deputy_head", "registrar", "finance_head", "student_affairs", "exams_head", "exams_deputy", "exams_staff",
  "confidential", "evaluator", "moderator", "exam_centre", "revaluation", "dean", "dept_head", "programme_coord", "faculty", "advisor", "office_staff", "service", "transport_head", "librarian", "erp_coordinator", "accreditation"];
const LEVELS = ["university", "campus", "faculty", "department", "programme"];

export async function addUsualTitles(): Promise<R> {
  const denied = await titlesDenied(); if (denied) return { ok: false, error: denied };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("add_usual_titles" as never);
  if (error) return { ok: false, error: clean(error, "Could not add them.") };
  revalidatePath(PATH);
  return { ok: true, message: Number(data) ? `${data} titles added. Rename any of them.` : "Titles already exist." };
}

export async function saveTitle(input: { id?: number | null; name: string; accessType: string; scopeLevel: string; active: boolean }): Promise<R> {
  const denied = await titlesDenied(); if (denied) return { ok: false, error: denied };
  const name = input.name.trim();
  if (name.length < 2 || name.length > 80) return { ok: false, error: "Give the title a name." };
  if (!ACCESS_TYPES.includes(input.accessType) || !LEVELS.includes(input.scopeLevel)) return { ok: false, error: "Choose the type and where it applies." };
  const supabase = await createClient();
  const row = { name, access_type: input.accessType, scope_level: input.scopeLevel, active: input.active };
  const { error } = input.id
    ? await supabase.from("position_title" as never).update(row as never).eq("id", input.id)
    : await supabase.from("position_title" as never).insert(row as never);
  if (error) return { ok: false, error: error.message.includes("duplicate") || error.message.includes("uq_position") ? "A title with this name exists." : clean(error, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).") };
  revalidatePath(PATH);
  return { ok: true, message: "Saved." };
}

export async function saveUnit(input: { id?: number | null; code: string; name: string; kind: string; parentId?: number | null }): Promise<R> {
  const denied = await titlesDenied(); if (denied) return { ok: false, error: denied };
  const code = input.code.trim().toUpperCase(), name = input.name.trim();
  if (!/^[A-Z0-9-]{1,12}$/.test(code) || name.length < 2) return { ok: false, error: "Give a short code and a name." };
  if (!["faculty", "school", "institute", "centre"].includes(input.kind)) return { ok: false, error: "Choose the kind." };
  const supabase = await createClient();
  const row = { code, name, kind: input.kind, parent_id: input.parentId ?? null };
  const { error } = input.id ? await supabase.from("academic_unit" as never).update(row as never).eq("id", input.id) : await supabase.from("academic_unit" as never).insert(row as never);
  if (error) return { ok: false, error: error.message.includes("duplicate") ? "This code is taken." : clean(error, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).") };
  revalidatePath(PATH);
  return { ok: true, message: "Saved." };
}

export async function setUnitParent(unitId: number, parentId: number | null): Promise<R> {
  const denied = await titlesDenied(); if (denied) return { ok: false, error: denied };
  const supabase = await createClient();
  const { error } = await supabase.from("academic_unit" as never).update({ parent_id: parentId } as never).eq("id", unitId);
  if (error) return { ok: false, error: clean(error, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).") };
  revalidatePath(PATH);
  return { ok: true, message: "Saved." };
}

export async function transferPosition(id: number, toStaff: number, on: string): Promise<R> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on)) return { ok: false, error: "Give the date." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("transfer_position" as never, { p_id: id, p_to_staff: toStaff, p_on: on, p_acting: false } as never);
  if (error) return { ok: false, error: clean(error, "Could not hand it over.") };
  revalidatePath(PATH); revalidatePath("/dashboard/settings/teachers");
  return { ok: true, message: "Handed over." };
}

export async function setDepartmentUnit(departmentId: number, unitId: number | null): Promise<R> {
  const denied = await titlesDenied(); if (denied) return { ok: false, error: denied };
  const supabase = await createClient();
  const { error } = await supabase.from("department" as never).update({ unit_id: unitId } as never).eq("id", departmentId);
  if (error) return { ok: false, error: "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact)." };
  revalidatePath(PATH);
  return { ok: true, message: "Saved." };
}

export async function assignPosition(input: { staffId: number; titleId: number; unitId: number | null; departmentId: number | null; programmeId: number | null; from: string; to: string; acting: boolean }): Promise<R> {
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  if (!input.staffId || !input.titleId) return { ok: false, error: "Choose the person and the title." };
  if ((input.from && !DATE.test(input.from)) || (input.to && !DATE.test(input.to))) return { ok: false, error: "Check the dates." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("assign_position" as never, { p_staff: input.staffId, p_title: input.titleId, p_unit: input.unitId, p_department: input.departmentId,
    p_programme: input.programmeId, p_from: input.from || null, p_to: input.to || null, p_acting: input.acting } as never);
  if (error) return { ok: false, error: clean(error, "Could not assign.") };
  revalidatePath(PATH); revalidatePath("/dashboard/settings/teachers");
  return { ok: true, message: "Assigned." };
}

export async function endPosition(id: number): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("end_position" as never, { p_id: id, p_on: null } as never);
  if (error) return { ok: false, error: clean(error, "Could not end it.") };
  revalidatePath(PATH); revalidatePath("/dashboard/settings/teachers");
  return { ok: true, message: "Ended today." };
}

// Every position a person has held, past and present.
export async function positionHistory(staffId: number) {
  const supabase = await createClient();
  const { data } = await supabase.from("staff_position" as never).select("id, starts_on, ends_on, acting, title:title_id(name), unit:unit_id(name), department:department_id(name), programme:programme_id(name)")
    .eq("staff_id", staffId).order("starts_on", { ascending: false }).limit(200);
  return (data ?? []) as unknown as { id: number; starts_on: string; ends_on: string | null; acting: boolean; title: { name: string } | null; unit: { name: string } | null; department: { name: string } | null; programme: { name: string } | null }[];
}

// "Registrar handles accreditation": the IT coordinator's switch (0272); with none, the head's.
export async function setRegistrarAccreditation(on: boolean): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_registrar_accreditation" as never, { p_on: on } as never);
  if (error) return { ok: false, error: clean(error, "Could not save.") };
  revalidatePath(PATH); revalidatePath("/dashboard/accreditation");
  return { ok: true, message: on ? "Registrars now handle accreditation." : "Accreditation is back with the IQAC title only." };
}

// The exam cell's own login (1004): a position account like office@ (examcell@<official domain>) holding the campus title
// "Exam Cell". The database checks who may (office, head, main admin, IT coordinator) and that the email is the institution's.
export async function createExamCellLogin(email: string, name: string): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("exam_cell_account_create" as never, { p_email: String(email ?? "").slice(0, 200), p_name: String(name ?? "").slice(0, 80) } as never);
  if (error) return { ok: false, error: clean(error, "Could not create the login.") };
  const r = data as { ok?: boolean; error?: string; email?: string } | null;
  if (!r?.ok) return { ok: false, error: r?.error ?? "Could not create the login." };
  revalidatePath(PATH);
  return { ok: true, message: `Done. The exam cell signs in with ${r.email}.` };
}
