// Shapes returned by the certification course functions (0996).
export type CcCourse = {
  id: number; title: string; department_id: number | null; department: string | null; coordinator_id: number | null; coordinator: string | null;
  description: string | null; hours: number; mode: "campus" | "online" | "hybrid"; starts_on: string | null; ends_on: string | null; schedule_note: string | null;
  apply_by: string | null; seats: number | null; programme_ids: number[]; year_nos: number[]; fee: number | null; credits: number | null; approval: "auto" | "coordinator";
  min_attendance: number | null; pass_marks: number | null; max_marks: number | null; cert_text: string | null; status: "draft" | "open" | "closed";
  programmes: string; enrolled: number; waiting: number; pending: number; manage?: boolean; seats_left?: number | null;
};
export type CcMine = {
  id: number; course_id: number; title: string; hours: number; mode: string; starts_on: string | null; ends_on: string | null; credits: number | null; fee: number | null;
  status: "applied" | "waitlist" | "enrolled" | "rejected"; result: "pass" | "fail" | null; marks: number | null; max_marks: number | null; note: string | null;
  min_attendance: number | null; pass_marks: number | null; held: number | null; present: number | null; pct: number | null; place: number | null;
  cert_id: number | null; cert_number: string | null; sessions: { on_date: string; topic: string | null; present: boolean | null }[];
};
export type CcCert = { id: number; number: string; title: string; hours: number; issued_on: string; token: string };
export type CcHome = {
  on: boolean; staff?: boolean; student?: boolean; courses?: CcCourse[]; available?: CcCourse[]; mine?: CcMine[]; certificates?: CcCert[]; export?: boolean;
  create?: { departments: { id: number; name: string }[]; any_department: boolean; programmes: { id: number; name: string }[]; staff: { id: number; name: string }[] } | null;
};
export type CcDetail = {
  course: CcCourse; manage: boolean;
  sessions: { id: number; on_date: string; topic: string | null; hours: number | null; taken: boolean; present: number }[];
  rows: { id: number; student_id: number; name: string; admission_no: string; status: string; applied_at: string; note: string | null; marks: number | null; result: "pass" | "fail" | null;
    held: number | null; present_count: number | null; pct: number | null; bill_id: number | null; ticks: Record<string, boolean>; cert_id: number | null; cert_number: string | null; cert_revoked: boolean | null }[];
};
export type CcCertData = {
  number: string; token: string; student: string; admission_no: string; course: string; department: string | null; hours: number; mode: string; starts_on: string | null; ends_on: string | null;
  cert_text: string | null; coordinator: string | null; issued_on: string; attendance_pct: number | null; marks: number | null; max_marks: number | null; credits: number | null; school: string;
};
export type CcExportRow = { title: string; department: string | null; mode: string; hours: number; starts_on: string | null; ends_on: string | null; coordinator: string | null; seats: number | null;
  fee: number | null; credits: number | null; status: string; applied: number; enrolled: number; completed: number; certificates: number };
export type MoocRow = { id: number; platform: string; course_name: string; provider: string | null; credits: number; grade: string | null; completed_on: string; status: string; note: string | null; has_file: boolean };

export const MODE: Record<string, string> = { campus: "On campus", online: "Online", hybrid: "Hybrid" };
export const dmy = (d: string | null | undefined) => (d ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");
export const hrs = (n: number) => `${Number(n)} hour${Number(n) === 1 ? "" : "s"}`;
