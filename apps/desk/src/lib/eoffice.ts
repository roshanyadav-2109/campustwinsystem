// Labels and shapes for e-office files (migration 0848). English only for now.
export const FILE_ACTIONS: [string, string][] = [["approval", "For approval"], ["comments", "For comments"], ["information", "For information"], ["signature", "For signature"]];
export const ACTION_LABEL: Record<string, string> = { originate: "Started", approval: "For approval", comments: "For comments", information: "For information", signature: "For signature", return: "Returned" };
export const CLOSE_DECISIONS: [string, string][] = [["approved", "Approved"], ["rejected", "Rejected"], ["disposed", "Disposed (no decision needed)"]];
export const DECISION_LABEL: Record<string, string> = { approved: "Approved", rejected: "Rejected", returned: "Returned", disposed: "Disposed" };
export const BOXES: { key: string; label: string; href: string }[] = [
  { key: "inbox", label: "With me", href: "/files" },
  { key: "pending", label: "Pending with me", href: "/files/list/pending" },
  { key: "sent", label: "Sent", href: "/files/list/sent" },
  { key: "open", label: "All open", href: "/files/list/open" },
  { key: "overdue", label: "Overdue", href: "/files/list/overdue" },
  { key: "closed", label: "Closed", href: "/files/list/closed" },
  { key: "archived", label: "Archived", href: "/files/list/archived" },
];
export const BOX_KEYS = BOXES.map((b) => b.key);

export type FileRow = {
  id: number; file_no: string; subject: string; category: string | null; priority: string; confidential: boolean; status: string; ticket_id: number | null;
  with_user: string | null; with_name: string | null; with_position: string | null; since: string; days_held: number; overdue: boolean;
  from_name: string | null; action: string | null; created_by_name: string | null; created_at: string; closed_at: string | null; decision: string | null; archived_at: string | null;
};
export type FileDetail = {
  id: number; org_id: string; file_no: string; subject: string; category: string | null; priority: string; confidential: boolean; ticket_id: number | null; status: string;
  with_user: string | null; with_name: string | null; with_position: string | null; since: string; created_by: string | null; created_by_name: string | null; created_at: string;
  closed_at: string | null; closed_by_name: string | null; decision: string | null; closing_remarks: string | null; archived_at: string | null;
};
export type FileNote = { id: number; kind: string; author_name: string; author_position: string | null; body: string; created_at: string };
export type FileLink = { id: number; title: string; url: string; added_by_name: string; created_at: string };
export type FileMove = {
  id: number; seq: number; from_name: string | null; from_position: string | null; to_name: string; to_position: string | null; action: string; instruction: string | null;
  sent_at: string; done_at: string | null; decision: string | null; decision_remarks: string | null;
};
export type FileView = {
  file: FileDetail; notes: FileNote[]; links: FileLink[]; moves: FileMove[]; ticket: { id: number; ref: string; subject: string } | null;
  can_act: boolean; is_admin: boolean; sla_days: number;
};
export type EoReport = {
  sla_days: number; open: number; overdue: number; closed_30d: number; avg_close_days: number | null;
  by_person: { user_id: string | null; name: string; position: string | null; pending: number; overdue: number; oldest_days: number }[];
  by_desk: { desk: string; stays: number; avg_hours: number | null }[];
};

// "2.5 days", "6 h": days held as people say it.
export function heldText(days: number): string {
  if (days < 1) return `${Math.max(1, Math.round(days * 24))} h`;
  const d = Math.round(days * 10) / 10;
  return `${d} ${d === 1 ? "day" : "days"}`;
}
export const hoursLabel = (h: number | null) => (h === null || h === undefined ? "" : h < 48 ? `${h} h` : `${Math.round((h / 24) * 10) / 10} days`);

// Days between two moments (the second defaults to now), for pages that show how long a file was held.
export const daysBetween = (from: string, to?: string | null) => ((to ? new Date(to).getTime() : Date.now()) - new Date(from).getTime()) / 86400e3;
