import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isolateCache } from "@/lib/isolate-cache";
import type { Session } from "@/lib/session";
import type { TreeData } from "@/lib/org-tree";

// "Who to contact" (0266): one database call returns the right chain for the caller.
export type Contact = {
  for_student: number | null; student_name: string | null; grp: string; role: string; handles: string; person: string;
  staff_id: number; unit: string | null; campus: string | null; work_email: string | null; work_phone: string | null;
  office_room: string | null; hours: string | null; sort: number; gender?: string | null; photo?: string | null;
};
// The photo, and the gender the default picture follows: contacts_for_me returns neither, so both are read once for the whole list.
// A photo the database function did return stays.
async function withFace<T extends { staff_id: number; photo?: string | null }>(supabase: Awaited<ReturnType<typeof createClient>>, rows: T[]): Promise<(T & { gender: string | null; photo: string | null })[]> {
  const ids = [...new Set(rows.map((r) => Number(r.staff_id)))];
  const chunks = Array.from({ length: Math.ceil(ids.length / 300) }, (_, i) => ids.slice(i * 300, (i + 1) * 300));
  const found = await Promise.all(chunks.map((c) => supabase.from("staff").select("id, gender, photo_path").in("id", c)));
  const by = new Map(found.flatMap((r) => (r.data ?? []) as unknown as { id: number; gender: string | null; photo_path: string | null }[]).map((s) => [Number(s.id), s] as const));
  return rows.map((r) => { const s = by.get(Number(r.staff_id)); return { ...r, gender: s?.gender ?? null, photo: r.photo ?? (s?.photo_path?.startsWith("https://") ? s.photo_path : null) }; });
}
export type Office = { name: string; phone: string | null; email: string | null } | null;
export type Card = { staff_id: number; full_name: string; work_email: string | null; work_phone: string | null; office_room: string | null; hours: string | null;
  show_phone: boolean; in_directory: boolean; qualifications: string | null; specialisation: string | null; bio: string | null };

async function load(): Promise<Contact[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("contacts_for_me" as never);
  return (await withFace(supabase, (data ?? []) as Contact[]))
    .map((c) => ({ ...c, staff_id: Number(c.staff_id), for_student: c.for_student == null ? null : Number(c.for_student), sort: Number(c.sort) }))
    .sort((a, b) => a.sort - b.sort || a.role.localeCompare(b.role) || a.person.localeCompare(b.person));
}
// the staff chart is the same for every staff member of an institution: kept a minute per institution
const staffChart = isolateCache<number, Contact[]>(60_000, () => load());

export async function getContacts(session: Session): Promise<Contact[]> {
  return session.staffId ? staffChart(session.schoolId) : load();
}

export async function getInstitutionOffice(): Promise<Office> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("institution_contact" as never);
  return ((data ?? []) as Office[])[0] ?? null;
}

export async function getMyCard(): Promise<Card | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_contact_card" as never);
  const r = ((data ?? []) as Card[])[0];
  return r ? { ...r, staff_id: Number(r.staff_id) } : null;
}

// The few entries that matter most to this person, for the dashboard card.
export function topContacts(all: Contact[], staff: boolean, n = 6): Contact[] {
  const seen = new Set<string>();
  if (!staff) {
    const child = all[0]?.for_student ?? null;
    return all.filter((c) => {
      if (c.for_student !== child || c.role.startsWith("Subject teacher")) return false;
      const k = `${c.role}-${c.staff_id}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).slice(0, n);
  }
  return all.filter((c) => {
    if (c.role === "Class teacher") return false;
    if (seen.has(c.role)) return false;
    seen.add(c.role);
    return true;
  }).slice(0, n);
}

// ---- the whole hierarchy chart (0268) ----
export type ChartNode = {
  tier: "top" | "head" | "office" | "academic" | "class" | "faculty" | "campus";
  grp: string; role: string; access: string; handles: string; person: string; staff_id: number; photo: string | null;
  dept_id: number | null; dept: string | null; faculty_unit: string | null; section_id: number | null; section: string | null;
  campus: string | null; campus_id: number | null; university_level: boolean; sort: number;
  work_email: string | null; work_phone: string | null; office_room: string | null; hours: string | null; gender?: string | null;
};
async function loadChart(): Promise<ChartNode[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("contact_chart" as never);
  return (await withFace(supabase, (data ?? []) as ChartNode[])).map((r) => ({
    ...r, staff_id: Number(r.staff_id), sort: Number(r.sort),
    dept_id: r.dept_id == null ? null : Number(r.dept_id), section_id: r.section_id == null ? null : Number(r.section_id),
    campus_id: r.campus_id == null ? null : Number(r.campus_id),
  }));
}
// the same for everyone at an institution (staff, students, parents): kept a minute per institution
const chartCache = isolateCache<number, ChartNode[]>(60_000, () => loadChart());
export async function getChart(session: Session): Promise<ChartNode[]> {
  return chartCache(session.schoolId);
}

// ---- the organisation chart (1079): everything it is derived from, in one value; src/lib/org-tree.ts builds the tree ----
async function loadTree(): Promise<TreeData | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("contact_tree" as never);
  if (error) throw new Error(error.message);
  return (data ?? null) as TreeData | null;
}
// staff of an institution all see the same: kept a minute. A student or parent gets only their own chain, never cached.
const staffTree = isolateCache<number, TreeData | null>(60_000, () => loadTree());
export async function getTree(session: Session): Promise<TreeData | null> {
  return session.staffId ? staffTree(session.schoolId) : loadTree();
}

// ---- faculty directory (0699, colleges and universities): teaching staff, courses from the teaching allocation ----
export type FacultyRow = {
  staff_id: number; full_name: string; photo: string | null; designation: string; dept: string; courses: { code: string; name: string }[];
  office_room: string | null; hours: string | null; work_email: string | null; work_phone: string | null;
  qualifications: string | null; specialisation: string | null; bio: string | null; gender?: string | null;
};
export async function getFacultyDirectory(): Promise<FacultyRow[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("faculty_directory" as never);
  return (await withFace(supabase, (data ?? []) as FacultyRow[])).map((r) => ({ ...r, staff_id: Number(r.staff_id), courses: r.courses ?? [] }));
}
export async function getFacultyDirectoryEnabled(): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("faculty_directory_enabled" as never);
  return data === true;
}
