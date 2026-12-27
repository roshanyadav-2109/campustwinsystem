"use server";
import { revalidatePath } from "next/cache";
import { phoneProblem, savedPhone } from "@/lib/phone";
import { getCurrentYear, getSession } from "@/lib/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { tenantPrefixForSchool, studentPhotoKey, presignPut, publicUrl, urlUnderPrefix, deleteObject } from "@/lib/r2";

// A student's own "Personal details". Students may not write school records
// directly, so this runs on the server with the service key — but only ever on
// the signed-in student's own record and their own parents, and only for the
// fields they are allowed to change: their phone, and their parents' phone and
// email. Everything else is shown, not changed.

export type ParentDetails = { id: number; name: string; relation: string | null; phone: string | null; email: string | null; isPrimary: boolean };
export type MyDetails = {
  name: string;
  admissionNo: string;
  dob: string | null;
  gender: string | null;
  email: string | null;
  phone: string | null;
  classSection: string | null;
  rollNo: number | null;
  classTeacher: string | null;
  classTeacherId?: number | null;
  schoolYear: string | null;
  parents: ParentDetails[];
  photoUrl: string | null;
  /** APAAR ID (in colleges also the ABC ID). The student types it here; the office can also record or correct it. */
  apaarId: string | null;
  higherEd: boolean;
};
export type SaveInput = { phone: string; apaarId: string; parents: { id: number; phone: string; email: string }[] };
export type Result = { ok: true } | { ok: false; error: string };

const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const tidy = (s: string) => s.replace(/\s+/g, " ").trim();

export async function loadMyDetails(): Promise<MyDetails | null> {
  const session = await getSession();
  if (session?.role !== "student" || !session.studentId) return null;
  const admin = createAdminClient();
  const year = await getCurrentYear();
  const [{ data: s }, { data: enr }, { data: links }, { data: idn }] = await Promise.all([
    admin.from("student").select("full_name, admission_no, dob, gender, email, phone, photo_path").eq("id", session.studentId).single(),
    year
      ? admin.from("student_enrollment").select("roll_no, section_id, section:section_id(name, class:class_id(name))")
          .eq("student_id", session.studentId).eq("academic_year_id", year.id).maybeSingle()
      : Promise.resolve({ data: null }),
    admin.from("guardian_student").select("is_primary, guardian:guardian_id(id, full_name, relation, phone, email)").eq("student_id", session.studentId),
    admin.from("student_identity" as never).select("apaar_id").eq("student_id", session.studentId).maybeSingle(),
  ]);
  if (!s) return null;

  const sec = (enr as { section: { name: string; class: { name: string } | null } | null } | null)?.section ?? null;
  let classTeacher: string | null = null, classTeacherId: number | null = null;
  if (enr && year) {
    const { data: ct } = await admin.from("teacher_allotment").select("staff:staff_id(id, full_name)")
      .eq("section_id", (enr as { section_id: number }).section_id).eq("academic_year_id", year.id).eq("is_class_teacher", true).limit(1).maybeSingle();
    const teacher = ct?.staff as unknown as { id: number; full_name: string } | null;
    classTeacher = teacher?.full_name ?? null;
    classTeacherId = teacher?.id ?? null;
  }

  const parents = ((links ?? []) as unknown as { is_primary: boolean; guardian: { id: number; full_name: string; relation: string | null; phone: string | null; email: string | null } | null }[])
    .filter((l) => l.guardian)
    .map((l) => ({ id: l.guardian!.id, name: l.guardian!.full_name, relation: l.guardian!.relation, phone: l.guardian!.phone, email: l.guardian!.email, isPrimary: l.is_primary }))
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));

  return {
    name: s.full_name,
    admissionNo: s.admission_no,
    dob: s.dob,
    gender: s.gender,
    email: s.email,
    phone: s.phone,
    classSection: sec ? `${sec.class?.name ?? ""}-${sec.name}` : null,
    rollNo: (enr as { roll_no: number | null } | null)?.roll_no ?? null,
    classTeacher,
    classTeacherId,
    schoolYear: year?.name ?? null,
    parents,
    photoUrl: (s as { photo_path?: string | null }).photo_path ?? null,
    apaarId: (idn as { apaar_id: string | null } | null)?.apaar_id ?? null,
    higherEd: session.school.higherEd,
  };
}

// ---- Student's own photo (self-service) ----
export type PhotoTicket = { ok: true; uploadUrl: string; publicUrl: string } | { ok: false; error: string };

export async function signMyPhotoUpload(contentType: string): Promise<PhotoTicket> {
  const session = await getSession();
  if (session?.role !== "student" || !session.studentId) return { ok: false, error: "Only a student can set this." };
  if (!contentType.startsWith("image/")) return { ok: false, error: "Only images." };
  const prefix = await tenantPrefixForSchool(session.schoolId);
  const key = studentPhotoKey(prefix, session.studentId, contentType);
  return { ok: true, uploadUrl: await presignPut(key), publicUrl: publicUrl(key) };
}

export async function saveMyPhoto(url: string): Promise<Result> {
  const session = await getSession();
  if (session?.role !== "student" || !session.studentId) return { ok: false, error: "Only a student can set this." };
  const prefix = await tenantPrefixForSchool(session.schoolId);
  if (!urlUnderPrefix(url, prefix)) return { ok: false, error: "That photo could not be saved." };
  const admin = createAdminClient();
  // Delete the previous object if it was stored under a different key (e.g. a
  // different extension), so storage never keeps an orphan.
  const { data: cur } = await admin.from("student").select("photo_path").eq("id", session.studentId).maybeSingle();
  const old = (cur as { photo_path?: string | null } | null)?.photo_path ?? null;
  if (old && old !== url) await deleteObject(old);
  const { error } = await admin.from("student").update({ photo_path: url }).eq("id", session.studentId);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/dashboard/details");
  return { ok: true };
}

export async function removeMyPhoto(): Promise<Result> {
  const session = await getSession();
  if (session?.role !== "student" || !session.studentId) return { ok: false, error: "Only a student can do this." };
  const admin = createAdminClient();
  const { data: cur } = await admin.from("student").select("photo_path").eq("id", session.studentId).maybeSingle();
  await deleteObject((cur as { photo_path?: string | null } | null)?.photo_path ?? null);
  const { error } = await admin.from("student").update({ photo_path: null }).eq("id", session.studentId);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/dashboard/details");
  return { ok: true };
}

export async function saveMyDetails(input: SaveInput): Promise<Result> {
  const session = await getSession();
  if (session?.role !== "student" || !session.studentId) return { ok: false, error: "Only a student can change these details." };
  const admin = createAdminClient();

  const phone = tidy(input.phone);
  const badPhone = phoneProblem(phone, "Your phone number");
  if (badPhone) return { ok: false, error: badPhone };
  const apaar = (input.apaarId ?? "").replace(/[\s-]/g, "");
  if (apaar && !/^[0-9]{12}$/.test(apaar)) return { ok: false, error: "The APAAR ID should be 12 digits. You can find it in DigiLocker or on your APAAR card." };

  // Only parents actually linked to this student.
  const { data: links } = await admin.from("guardian_student").select("guardian_id").eq("student_id", session.studentId);
  const mine = new Set((links ?? []).map((l) => l.guardian_id));
  for (const p of input.parents) {
    if (!mine.has(p.id)) return { ok: false, error: "You can only change your own parents' details." };
    const ph = tidy(p.phone), em = tidy(p.email).toLowerCase();
    const bad = phoneProblem(ph, "The parent's phone number");
    if (bad) return { ok: false, error: bad };
    if (em && !EMAIL_OK.test(em)) return { ok: false, error: "A parent's email does not look right." };
    if (em) {
      // One email = one person's sign-in, so it can't already belong to someone else.
      const exact = em.replace(/[\\%_]/g, (c) => `\\${c}`);
      const [st, gu, su] = await Promise.all([
        admin.from("staff").select("id").ilike("email", exact).limit(1),
        admin.from("guardian").select("id").ilike("email", exact).neq("id", p.id).limit(1),
        admin.from("student").select("id").ilike("email", exact).limit(1),
      ]);
      if (st.data?.length || gu.data?.length || su.data?.length) return { ok: false, error: `${em} is already used by someone else here.` };
    }
  }

  const { error } = await admin.from("student").update({ phone: savedPhone(phone) }).eq("id", session.studentId);
  if (error) return { ok: false, error: "Could not save. Try again; if it keeps failing, ask your office (see Who to contact)." };
  // APAAR: the student's own entry (the office can also record or correct it). Leaving the box empty keeps what is there.
  if (apaar) {
    const { data: cur } = await admin.from("student_identity" as never).select("apaar_id").eq("student_id", session.studentId).maybeSingle();
    if ((cur as { apaar_id: string | null } | null)?.apaar_id !== apaar) {
      const { data: taken } = await admin.from("student_identity" as never).select("student_id").eq("school_id", session.schoolId).eq("apaar_id", apaar).neq("student_id", session.studentId).limit(1);
      if ((taken as unknown[] | null)?.length) return { ok: false, error: "This APAAR ID is already on another student's record. Check the number, or ask the office (see Who to contact)." };
      const { error: aErr } = await admin.from("student_identity" as never)
        .upsert({ student_id: session.studentId, school_id: session.schoolId, apaar_id: apaar } as never, { onConflict: "student_id" });
      if (aErr) return { ok: false, error: "Your APAAR ID could not be saved. Try again; if it keeps failing, ask your office (see Who to contact)." };
    }
  }
  for (const p of input.parents) {
    const { error: gErr } = await admin.from("guardian")
      .update({ phone: savedPhone(p.phone), email: tidy(p.email).toLowerCase() || null }).eq("id", p.id);
    if (gErr) return { ok: false, error: "Your phone was saved, but a parent's details could not be. Try again." };
  }
  revalidatePath("/dashboard/details");
  return { ok: true };
}
