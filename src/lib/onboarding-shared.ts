// Onboarding tracker (1020): types and labels, safe for client components (src/lib/onboarding.ts is server-only and re-exports these).
export type Person = { id: number; name: string };
export type OnbRow = {
  id: number; name: string; status: "active" | "paused" | "done"; customer_id: number | null; school_id: number | null; university_id: number | null;
  live: boolean; went_live_on: string | null; target_golive: string | null; signed_off_on: string | null; owner: Person | null;
  tasks_done: number; tasks: number; tasks_overdue: number; checklist_done: number; checklist: number; blockers: number; pct: number;
  next: { title: string; due_on: string | null; scheduled_at: string | null } | null; updated_at: string;
};
export type OnbTask = {
  id: number; kind: "data" | "training" | "golive" | "signoff" | "other"; title: string; due_on: string | null; scheduled_at: string | null;
  audience: string | null; note: string | null; done_at: string | null; done_by: string | null; owner: Person | null; overdue: boolean;
};
export type OnbBlocker = { id: number; task_id: number | null; task: string | null; body: string; raised_by: string; raised_at: string; resolved_at: string | null; resolved_by: string | null; resolution: string | null };
export type OnbCampus = { id: number; name: string; done: number; total: number; steps: Record<string, unknown> };
export type OnbDetail = OnbRow & {
  signed_off_name: string | null; signed_off_by: string | null; started_by: string; created_at: string; checklist_at: string | null;
  checklist_detail: { done: number; total: number; campuses: OnbCampus[] } | null;
  institution: { kind: "school" | "university"; id: number; name: string; slug: string } | null;
};

export const KIND: Record<OnbTask["kind"], string> = { data: "Data migration", training: "Training", golive: "Go-live", signoff: "Sign-off", other: "Other" };
export const OSTATUS: Record<OnbRow["status"], string> = { active: "In progress", paused: "Paused", done: "Done" };
