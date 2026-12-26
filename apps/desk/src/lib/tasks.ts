// Labels and shapes for tasks (migration 0849). English only for now.
export const TASK_STATUS: [string, string][] = [["todo", "To do"], ["in_progress", "In progress"], ["blocked", "Blocked"], ["done", "Done"]];
export const TASK_STATUS_LABEL: Record<string, string> = Object.fromEntries(TASK_STATUS);
export const TASK_STATUS_TONE: Record<string, "ok" | "warn" | "bad" | "off"> = { todo: "off", in_progress: "warn", blocked: "bad", done: "ok" };
export const RECUR: [string, string][] = [["", "Does not repeat"], ["daily", "Every day"], ["weekly", "Every week"], ["monthly", "Every month"]];
export const RECUR_LABEL: Record<string, string> = { daily: "Every day", weekly: "Every week", monthly: "Every month" };

export type TaskRow = {
  id: number; title: string; status: string; priority: string; due_date: string | null; overdue: boolean; recur: string | null; created_by: string | null; created_by_name: string | null;
  file_id: number | null; file_no: string | null; ticket_id: number | null; assignees: { user_id: string; name: string }[];
  items_total: number; items_done: number; comments: number; completed_at: string | null; created_at: string;
};
export type TaskDetail = {
  id: number; org_id: string; title: string; description: string | null; priority: string; status: string; due_date: string | null; recur: string | null; recur_until: string | null;
  file_id: number | null; ticket_id: number | null; created_by: string | null; created_by_name: string | null; created_at: string; completed_at: string | null;
};
export type TaskView = {
  task: TaskDetail; assignees: { user_id: string; name: string }[];
  items: { id: number; label: string; done: boolean }[];
  comments: { id: number; author_name: string; body: string; created_at: string }[];
  file: { id: number; file_no: string; subject: string } | null; ticket: { id: number; ref: string; subject: string } | null;
  meeting: { id: number; title: string; held_on: string } | null;
  can_edit: boolean; can_status: boolean; can_comment: boolean; can_assign_others: boolean;
};
export type TaskReport = {
  from: string; to: string; due: number; done: number; on_time: number; late: number; overdue_open: number; on_time_pct: number | null;
  by_person: { user_id: string; name: string; due: number; done: number; on_time: number; late: number; overdue_open: number; on_time_pct: number | null }[];
};
