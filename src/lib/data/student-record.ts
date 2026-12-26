import { createClient } from "@/lib/supabase/server";
import { untyped } from "@/lib/data/schedule";

// Everything about one student, read with the signed-in person's own access:
// the database decides what they may see (identity details only for the
// office and principal; everyone else gets null there).

export type StudentProfile = {
  admission_date: string | null; admitted_class: string | null; previous_school: string | null;
  mother_tongue: string | null; nationality: string | null; place_of_birth: string | null;
  blood_group: string | null; house: string | null;
  address_line: string | null; city: string | null; state: string | null; pincode: string | null;
  allergies: string | null; medical_notes: string | null; emergency_name: string | null; emergency_phone: string | null;
  mother_name: string | null; father_name: string | null; height_cm: number | null; weight_kg: number | null; medium: string | null; stream: string | null;
  prev_result: string | null; prev_percent: number | null; prev_attendance_days: number | null; facilities: string[];
  admission_quota: string | null; admission_programme: string | null;
  qual_board: string | null; qual_exam: string | null; qual_year: number | null; qual_roll_no: string | null;
  qual_marks: number | null; qual_max_marks: number | null; qual_cgpa: number | null; qual_percent: number | null;
  perm_same: boolean; perm_line1: string | null; perm_line2: string | null; perm_city: string | null; perm_district: string | null;
  perm_state: string | null; perm_pincode: string | null; perm_country: string | null;
};
export type StudentIdentity = {
  apaar_id: string | null; pen: string | null; aadhaar_last4: string | null; category: string | null;
  religion: string | null; special_needs: boolean; special_needs_note: string | null; bpl: boolean;
  aadhaar_name: string | null; minority: string | null; disadvantaged: boolean; aay: boolean; disability_type: string | null; udid_no: string | null; rte_admission: boolean;
};
export type StudentRecord = {
  id: number; fullName: string; admissionNo: string; dob: string | null; gender: string | null; photoUrl: string | null;
  email: string | null; phone: string | null; status: string; leftOn: string | null; exitRemark: string | null;
  classLabel: string | null; rollNo: number | null;
  guardians: { id: number; name: string; relation: string | null; phone: string | null; email: string | null; occupation: string | null; organisation: string | null; incomeBand: string | null }[];
  siblings: { id: number; name: string; classLabel: string | null; photo: string | null; gender: string | null }[];
  profile: StudentProfile | null;
  identity: StudentIdentity | null;
};

export const EMPTY_PROFILE: StudentProfile = {
  admission_date: null, admitted_class: null, previous_school: null, mother_tongue: null, nationality: null, place_of_birth: null,
  blood_group: null, house: null, address_line: null, city: null, state: null, pincode: null,
  allergies: null, medical_notes: null, emergency_name: null, emergency_phone: null,
  mother_name: null, father_name: null, height_cm: null, weight_kg: null, medium: null, stream: null, prev_result: null, prev_percent: null, prev_attendance_days: null, facilities: [],
  admission_quota: null, admission_programme: null, qual_board: null, qual_exam: null, qual_year: null, qual_roll_no: null,
  qual_marks: null, qual_max_marks: null, qual_cgpa: null, qual_percent: null,
  perm_same: true, perm_line1: null, perm_line2: null, perm_city: null, perm_district: null, perm_state: null, perm_pincode: null, perm_country: null,
};
export const EMPTY_IDENTITY: StudentIdentity = {
  apaar_id: null, pen: null, aadhaar_last4: null, category: null, religion: null, special_needs: false, special_needs_note: null, bpl: false,
  aadhaar_name: null, minority: null, disadvantaged: false, aay: false, disability_type: null, udid_no: null, rte_admission: false,
};

const PROFILE_COLS = "admission_date, admitted_class, previous_school, mother_tongue, nationality, place_of_birth, blood_group, house, address_line, city, state, pincode, allergies, medical_notes, emergency_name, emergency_phone, mother_name, father_name, height_cm, weight_kg, medium, stream, prev_result, prev_percent, prev_attendance_days, facilities, admission_quota, admission_programme, qual_board, qual_exam, qual_year, qual_roll_no, qual_marks, qual_max_marks, qual_cgpa, qual_percent, perm_same, perm_line1, perm_line2, perm_city, perm_district, perm_state, perm_pincode, perm_country";
const IDENTITY_COLS = "apaar_id, pen, aadhaar_last4, category, religion, special_needs, special_needs_note, bpl, aadhaar_name, minority, disadvantaged, aay, disability_type, udid_no, rte_admission";

export async function getStudentRecord(studentId: number, yearId: number | null, withIdentity: boolean): Promise<StudentRecord | null> {
  const supabase = await createClient();
  const db = await untyped();
  const { data: s } = await supabase.from("student")
    .select("id, full_name, admission_no, dob, gender, email, phone, status, left_on, exit_remark, photo_path").eq("id", studentId).maybeSingle();
  if (!s) return null;

  const [{ data: en }, { data: gs }, { data: prof }, ident] = await Promise.all([
    yearId
      ? supabase.from("student_enrollment").select("roll_no, section:section_id(name, class:class_id(name))").eq("student_id", studentId).eq("academic_year_id", yearId).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from("guardian_student").select("guardian_id, guardian(full_name, relation, phone, email, occupation, organisation, income_band)").eq("student_id", studentId),
    db.from("student_profile").select(PROFILE_COLS).eq("student_id", studentId).maybeSingle(),
    withIdentity ? db.from("student_identity").select(IDENTITY_COLS).eq("student_id", studentId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const sec = (en as unknown as { roll_no: number | null; section: { name: string; class: { name: string } | null } | null } | null);
  const links = (gs ?? []) as unknown as { guardian_id: number; guardian: { full_name: string; relation: string | null; phone: string | null; email: string | null; occupation: string | null; organisation: string | null; income_band: string | null } | null }[];

  // Brothers and sisters: other children of the same parents, this year.
  let siblings: StudentRecord["siblings"] = [];
  const guardianIds = links.map((l) => l.guardian_id);
  if (guardianIds.length) {
    const { data: sib } = await supabase.from("guardian_student").select("student_id, student(full_name, photo_path, gender)").in("guardian_id", guardianIds).neq("student_id", studentId);
    const ids = [...new Set(((sib ?? []) as unknown as { student_id: number }[]).map((r) => r.student_id))];
    const people = new Map(((sib ?? []) as unknown as { student_id: number; student: { full_name: string; photo_path: string | null; gender: string | null } | null }[]).map((r) => [r.student_id, r.student]));
    const { data: sibEn } = ids.length && yearId
      ? await supabase.from("student_enrollment").select("student_id, section:section_id(name, class:class_id(name))").in("student_id", ids).eq("academic_year_id", yearId)
      : { data: [] };
    const cls = new Map(((sibEn ?? []) as unknown as { student_id: number; section: { name: string; class: { name: string } | null } | null }[])
      .map((r) => [r.student_id, r.section ? `${r.section.class?.name ?? ""}-${r.section.name}` : null]));
    siblings = ids.map((id) => ({ id, name: people.get(id)?.full_name ?? "Student", classLabel: cls.get(id) ?? null, photo: people.get(id)?.photo_path ?? null, gender: people.get(id)?.gender ?? null }));
  }

  return {
    id: s.id, fullName: s.full_name, admissionNo: s.admission_no, dob: s.dob, gender: s.gender as string | null, photoUrl: (s as { photo_path?: string | null }).photo_path ?? null,
    email: s.email, phone: s.phone, status: s.status, leftOn: s.left_on, exitRemark: s.exit_remark,
    classLabel: sec?.section ? `${sec.section.class?.name ?? ""}-${sec.section.name}` : null, rollNo: sec?.roll_no ?? null,
    guardians: links.filter((l) => l.guardian).map((l) => ({ id: l.guardian_id, name: l.guardian!.full_name, relation: l.guardian!.relation, phone: l.guardian!.phone, email: l.guardian!.email, occupation: l.guardian!.occupation, organisation: l.guardian!.organisation, incomeBand: l.guardian!.income_band })),
    siblings,
    profile: (prof as StudentProfile | null) ?? null,
    identity: withIdentity ? ((ident.data as StudentIdentity | null) ?? null) : null,
  };
}
