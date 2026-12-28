import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { isolateCache } from "@/lib/isolate-cache";

// One database call per dashboard part (migration 0251). Each summary checks the
// caller's position itself and answers null when the person doesn't hold it.
async function rpc<T>(name: string): Promise<T | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(name as never);
  if (error) return null;
  return (data ?? null) as T | null;
}

export type HeadSummary = {
  semester_id: number | null; attendance_minimum: number;
  departments: { id: number; name: string; students: number; faculty: number; attendance: number | null; short: number; pass_pct: number | null }[];
  exam: { session: string; registrations: number; admit_cards: number; papers: number; papers_ready: number; papers_held: number; scripts: number; scripts_marked: number; published: boolean } | null;
  fees: { billed: number; collected: number; overdue: number } | null;
  collected_month: number;
  admissions: Record<string, number>;
  overloaded: number;
};
export type RegistrarSummary = {
  letters_pending: number; transcripts_pending: number; transfers_out: number; transfers_in: number; certificates_month: number;
};
export type FinanceSummary = {
  today: number; month: number; refunds_month: number; overdue_students: number; concessions: number; letters_pending: number;
  ageing: { d30: number; d60: number; d90: number; over90: number };
};
export type CoeSession = {
  id: number; name: string; kind: string | null; published: boolean; registrations: number; admit_cards: number; papers: number;
  papers_received: number; papers_held: number; scripts: number; evaluated: number; moderated: number; shortage_allowed: number;
};
export type CoeSummary = { sessions: CoeSession[]; reval_pending: number; supp_pending: number; transcripts_pending: number };
export type AffairsSummary = {
  beds: number; occupied: number; out_now: number; late: number; passes_pending: number; talk_flags: number;
  corrections_pending: number; relaxations_pending: number; letters_pending: number; transcripts_pending: number;
};
export type WardenHostel = { hostel: string; beds: number; occupied: number; out_now: number; pending: number; late: { student_id?: number; name: string; back_by: string }[] };
export type DepartmentSummary = {
  attendance_minimum: number;
  courses: { label: string; attendance: number | null; short: number; pass_pct: number | null; coverage: number | null }[];
  faculty: { name: string; periods: number; pass_pct: number | null; scripts_pending: number }[];
  departments: { name: string; attendance: number | null }[];
  scripts_pending: number;
};
export type Mentee = {
  id: number; name: string; admission_no: string; attendance: number | null; backlogs: number | null; cgpa: number[]; dues: number;
  last_note: { note: string; at: string } | null;
};
export type FacultyDay = {
  lectures: { period: number; section: string; subject: string | null; room: string | null; marked: boolean }[];
  scripts_pending: number; board_unanswered: number;
};

// The head's institution-wide numbers are the same for every head of that
// institution, so they are kept for a minute per institution (the caller's
// position is checked first by the page, and the call itself checks again).
const headCache = isolateCache<number, HeadSummary | null>(60_000, () => rpc<HeadSummary>("he_head_summary"));
export const getHeadSummary = (schoolId: number) => headCache(schoolId);
export const getRegistrarSummary = () => rpc<RegistrarSummary>("he_registrar_summary");
export const getFinanceSummary = () => rpc<FinanceSummary>("he_finance_summary");
export const getCoeSummary = () => rpc<CoeSummary>("he_coe_summary");
export const getAffairsSummary = () => rpc<AffairsSummary>("he_affairs_summary");
export const getWardenSummary = () => rpc<WardenHostel[]>("he_warden_summary");
export const getDepartmentSummary = cache(() => rpc<DepartmentSummary>("he_department_summary")); // several blocks of the home ask for it
export type DepartmentDetail = {
  minimum: number; students: number; average: number | null; short_total: number;
  short: { id: number; name: string; roll: string | null; section: string | null; pct: number }[];
  results: { appeared: number; passed: number; pass_pct: number | null; weakest: { label: string; pass_pct: number | null; failed: number }[] } | null;
  teaching: { teacher_id?: number; teacher: string; items: { subject: string; section: string | null; part: string | null }[] }[];
};
export const getDepartmentDetail = cache(() => rpc<DepartmentDetail>("he_department_detail")); // several blocks of the home ask for it
export const getMentees = cache(() => rpc<Mentee[]>("he_mentees"));
export const getFacultyDay = () => rpc<FacultyDay>("he_faculty_today");
