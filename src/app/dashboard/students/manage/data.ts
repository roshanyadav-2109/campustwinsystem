import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Gender } from "./rules";

// What the student screens show for one student this year: their details,
// their current-year class, and their first (primary) parent.
export type StudentRecord = {
  id: number;
  fullName: string;
  admissionNo: string;
  dob: string | null;
  gender: Gender | null;
  photo: string | null;
  email: string | null;
  phone: string | null;
  sectionId: number | null;
  classSection: string | null;
  rollNo: number | null;
  left: boolean;
  guardian: { id: number; fullName: string; relation: string | null; phone: string | null; email: string | null; occupation: string | null; organisation: string | null; incomeBand: string | null } | null;
  /** every parent and guardian (father, mother, guardian), main one first */
  guardians: { id: number; fullName: string; relation: string | null; phone: string | null; email: string | null }[];
};

export type StudentList = { rows: StudentRecord[]; total: number; page: number; pageSize: number };

export const PAGE_SIZE = 50;

type GuardianRow = { id: number; full_name: string; relation: string | null; phone: string | null; email: string | null; occupation: string | null; organisation: string | null; income_band: string | null };
type Raw = {
  id: number; full_name: string; admission_no: string; dob: string | null; gender: Gender | null; photo_path: string | null; email: string | null; phone: string | null;
  student_enrollment: { section_id: number; roll_no: number | null; status: string; academic_year_id: number;
    section: { name: string; class: { name: string } | null } | null }[];
  guardian_student: { is_primary: boolean; guardian: GuardianRow | null }[];
};

const SELECT =
  "id, full_name, admission_no, dob, gender, photo_path, email, phone, " +
  "student_enrollment!inner(section_id, roll_no, status, academic_year_id, section:section_id(name, class:class_id(name))), " +
  "guardian_student(is_primary, guardian:guardian_id(id, full_name, relation, phone, email, occupation, organisation, income_band))";

function toRecord(r: Raw): StudentRecord {
  const e = r.student_enrollment[0];
  const sec = e?.section ?? null;
  const links = [...(r.guardian_student ?? [])].sort((a, b) => Number(b.is_primary) - Number(a.is_primary));
  const g = links.find((l) => l.guardian)?.guardian ?? null;
  return {
    id: r.id,
    fullName: r.full_name,
    admissionNo: r.admission_no,
    dob: r.dob,
    gender: r.gender,
    photo: r.photo_path,
    email: r.email,
    phone: r.phone,
    sectionId: e?.section_id ?? null,
    classSection: sec ? (sec.class ? `${sec.class.name}-${sec.name}` : sec.name) : null,
    rollNo: e?.roll_no ?? null,
    left: e?.status === "transferred",
    guardian: g ? { id: g.id, fullName: g.full_name, relation: g.relation, phone: g.phone, email: g.email, occupation: g.occupation, organisation: g.organisation, incomeBand: g.income_band } : null,
    guardians: links.flatMap((l) => (l.guardian ? [{ id: l.guardian.id, fullName: l.guardian.full_name, relation: l.guardian.relation, phone: l.guardian.phone, email: l.guardian.email }] : [])),
  };
}

// Current-year students for the office list, newest filters applied, one page
// at a time. RLS limits what anyone but office/principal would see.
export async function listStudents(opts: {
  yearId: number; sectionId: number | null; q: string; left: boolean; page: number;
}): Promise<StudentList> {
  const supabase = await createClient();
  const from = opts.page * PAGE_SIZE;
  let query = supabase
    .from("student")
    .select(SELECT, { count: "exact" })
    .eq("student_enrollment.academic_year_id", opts.yearId);
  query = opts.left
    ? query.eq("student_enrollment.status", "transferred")
    : query.neq("student_enrollment.status", "transferred");
  if (opts.sectionId) query = query.eq("student_enrollment.section_id", opts.sectionId);
  // Characters that would break the filter syntax are dropped, not escaped.
  const term = opts.q.replace(/[,()%*\\]/g, " ").trim().slice(0, 60);
  if (term) query = query.or(`full_name.ilike.%${term}%,admission_no.ilike.%${term}%`);
  const { data, count } = await query.order("full_name").range(from, from + PAGE_SIZE - 1);
  return {
    rows: ((data ?? []) as unknown as Raw[]).map(toRecord),
    total: count ?? 0,
    page: opts.page,
    pageSize: PAGE_SIZE,
  };
}

// Full details for a set of students (a class roster), keyed by id.
export async function getStudentRecords(ids: number[], yearId: number): Promise<Map<number, StudentRecord>> {
  if (!ids.length) return new Map();
  const supabase = await createClient();
  const { data } = await supabase
    .from("student")
    .select(SELECT)
    .eq("student_enrollment.academic_year_id", yearId)
    .in("id", ids);
  return new Map(((data ?? []) as unknown as Raw[]).map((r) => [r.id, toRecord(r)]));
}

// Every current student of one section (or of all sections) this year, for the office's
// "download to edit" sheet. At most 2000, the same as one upload.
export async function listStudentsForEdit(yearId: number, sectionId: number | null): Promise<StudentRecord[]> {
  const supabase = await createClient();
  const out: StudentRecord[] = [];
  for (let from = 0; from < 2000; from += 1000) {
    let query = supabase.from("student").select(SELECT)
      .eq("student_enrollment.academic_year_id", yearId).neq("student_enrollment.status", "transferred");
    if (sectionId) query = query.eq("student_enrollment.section_id", sectionId);
    const { data, error } = await query.order("id").range(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as unknown as Raw[]).map(toRecord));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}
