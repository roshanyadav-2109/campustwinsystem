import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// Who may use a fingerprint (owner decision, 30 Nov 2026): only students, parents and teachers who hold no position.
// Every administrative or position login (principal, office, management, IT coordinator, transport, nurse, accounts,
// VC, registrar, deans, ... : staff role other than subject / class teacher, or any active position or tick) signs in
// with Google, Microsoft, or email + password + authenticator code (+ backup codes). Owner / support / HR / alumni
// logins are not school people and never use a fingerprint.

export const OFFICE_LOGIN_TEXT = "This is an office login. Use Google, Microsoft, or your password and the code from your authenticator app.";
const TEACHER = new Set(["subject_teacher", "class_teacher"]);

export async function plainPerson(userId: string): Promise<boolean> {
  const admin = createAdminClient();
  const [{ data: ms }, { data: prof }] = await Promise.all([
    admin.from("person_membership" as never).select("role, staff_id").eq("user_id", userId),
    admin.from("profile").select("role, staff_id, university_id").eq("id", userId).maybeSingle(),
  ]);
  const rows = ((ms ?? []) as unknown as { role: string; staff_id: number | null }[]);
  const p = prof as { role: string; staff_id: number | null; university_id: number | null } | null;
  if (!rows.length && !p) return false;
  if (p?.university_id) return false;                       // a university's central administrator
  if (p && !["student", "guardian", "staff", ...TEACHER].includes(p.role)) return false;
  const staffIds = new Set<number>();
  for (const m of rows) {
    if (m.role === "staff" && m.staff_id) staffIds.add(m.staff_id);
    else if (m.role !== "student" && m.role !== "guardian") return false;
  }
  if (p?.staff_id) staffIds.add(p.staff_id);
  if (!staffIds.size) return true;
  const ids = [...staffIds];
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const [{ data: staff }, { data: pos }] = await Promise.all([
    admin.from("staff" as never).select("id, role, transport_head, medical_officer, erp_coordinator" as never).in("id" as never, ids as never) as unknown as Promise<{ data: { id: number; role: string; transport_head: boolean; medical_officer: boolean; erp_coordinator: boolean }[] | null }>,
    admin.from("staff_position" as never).select("id").in("staff_id" as never, ids as never).or(`ends_on.is.null,ends_on.gte.${today}`).limit(1) as unknown as Promise<{ data: { id: number }[] | null }>,
  ]);
  if (pos?.length) return false;
  return !!staff?.length && staff.every((s) => TEACHER.has(String(s.role)) && !s.transport_head && !s.medical_officer && !s.erp_coordinator);
}

// Who is asked to name the computer (tester item 32, 13 Dec 2026): office, position and shared logins only. A student, a parent,
// a teacher and a teacher with an academic post (HoD, Dean, programme coordinator) are personal logins and skip it (0 / 1011).
export async function needsDeviceName(userId: string): Promise<boolean> {
  const { data, error } = await (createAdminClient() as unknown as { schema(s: string): { rpc(f: string, a: object): PromiseLike<{ data: unknown; error: unknown }> } })
    .schema("core").rpc("device_needs_name", { p_user: userId });
  if (error) return !(await plainPerson(userId));   // never block sign-in over this: fall back to the old rule
  return data !== false;
}
