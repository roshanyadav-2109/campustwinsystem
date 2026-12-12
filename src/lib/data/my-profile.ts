import { createClient } from "@/lib/supabase/server";

// A student's (or a parent's child's) own profile, read-only. The database function public.my_student_profile (0993)
// answers only for the signed-in student's own record or a parent's own child, so nothing here widens access.
export type MyProfile = {
  id: number; name: string; admission_no: string; dob: string | null; gender: string | null; status: string;
  email: string | null; phone: string | null; university_reg_no: string | null; photo: string | null;
  class: string | null; roll_no: number | null; year: string | null;
  profile: {
    admission_date: string | null; admitted_class: string | null; previous_school: string | null; prev_result: string | null; prev_percent: number | null;
    prev_attendance_days: number | null; mother_tongue: string | null; nationality: string | null; place_of_birth: string | null; blood_group: string | null;
    house: string | null; medium: string | null; stream: string | null; height_cm: number | null; weight_kg: number | null;
    address_line: string | null; city: string | null; state: string | null; pincode: string | null;
    allergies: string | null; emergency_name: string | null; emergency_phone: string | null; mother_name: string | null; father_name: string | null;
    admission_quota: string | null; admission_programme: string | null;
    qual_board: string | null; qual_exam: string | null; qual_year: number | null; qual_roll_no: string | null;
    qual_marks: number | null; qual_max_marks: number | null; qual_cgpa: number | null; qual_percent: number | null;
    perm_same: boolean; perm_line1: string | null; perm_line2: string | null; perm_city: string | null; perm_district: string | null;
    perm_state: string | null; perm_pincode: string | null; perm_country: string | null;
  } | null;
  identity: { apaar_id: string | null; pen: string | null; aadhaar_last4: string | null; category: string | null; religion: string | null; minority: string | null } | null;
  guardians: { id: number; name: string; relation: string | null; primary: boolean; phone: string | null; email: string | null; occupation: string | null; organisation: string | null; income_band: string | null }[];
};

export async function getMyStudentProfile(studentId: number): Promise<MyProfile | null> {
  const { data } = await (await createClient()).rpc("my_student_profile" as never, { p_student: studentId } as never);
  return (data as MyProfile | null) ?? null;
}

/** The important fields, with what to ask the office for when one is empty. */
export function completeness(p: MyProfile, higherEd: boolean): { percent: number; filled: number; total: number; missing: string[] } {
  const pr = p.profile, id = p.identity;
  const checks: [string, unknown][] = [
    ["date of birth", p.dob], ["gender", p.gender], ["phone number", p.phone], ["email", p.email],
    ["blood group", pr?.blood_group], ["address", pr?.address_line], ["pincode", pr?.pincode], ["city", pr?.city],
    ["nationality", pr?.nationality], ["mother tongue", pr?.mother_tongue], ["religion", id?.religion], ["category", id?.category],
    ["father's name", pr?.father_name], ["mother's name", pr?.mother_name],
    ["a parent's phone number", p.guardians.some((g) => g.phone) || p.guardians.length === 0 ? "x" : null],
    ["emergency contact", pr?.emergency_phone], ["date of admission", pr?.admission_date],
    [higherEd ? "previous college or school" : "previous school", pr?.previous_school],
    [higherEd ? "APAAR / ABC ID" : "APAAR ID", id?.apaar_id],
    ["admission quota or category", pr?.admission_quota],
    ["a parent's occupation", p.guardians.length === 0 || p.guardians.some((g) => g.occupation) ? "x" : null],
    // the qualifying exam and a separate permanent address matter for colleges and universities
    ...(higherEd ? [
      ["qualifying exam", pr?.qual_exam], ["qualifying exam marks or CGPA", pr?.qual_marks ?? pr?.qual_cgpa ?? pr?.qual_percent],
    ] as [string, unknown][] : []),
    ["permanent address", pr?.perm_same === false ? pr?.perm_line1 : pr?.address_line],
  ];
  const missing = checks.filter(([, v]) => v === null || v === undefined || v === "").map(([k]) => k);
  const total = checks.length, filled = total - missing.length;
  return { percent: Math.round((filled / total) * 100), filled, total, missing };
}
