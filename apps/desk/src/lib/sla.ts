// Service levels: wording and small helpers shared by the SLA settings pages, notifications and reports (package C).
export const DAYS = [["mon", "Monday"], ["tue", "Tuesday"], ["wed", "Wednesday"], ["thu", "Thursday"], ["fri", "Friday"], ["sat", "Saturday"], ["sun", "Sunday"]] as const;
export type Weekly = Partial<Record<(typeof DAYS)[number][0], [string, string][]>>;

export const PAUSE_STATUSES: [string, string][] = [["waiting", "Waiting for their reply"], ["on_hold", "On hold"]];
export const PRIORITY_LABEL: Record<string, string> = { low: "Low", normal: "Normal", high: "High", urgent: "Urgent" };

export const NOTIFICATION_TEXT: Record<string, string> = {
  respond_breached: "First reply is late",
  resolve_breached: "Not resolved in time",
  escalated: "A late request came to you",
  low_csat: "Low satisfaction rating",
  assigned: "Given to you",
  new_in_queue: "New request for your team",
  requester_replied: "You have a new reply",
  watched_reply: "A request you follow has a reply",
  mentioned: "Someone wrote your name in a note",
  stage_overdue: "A case stage is overdue",
  grievance_moved_up: "A grievance moved up to your team",
  grievance_overdue: "A grievance is overdue",
  grievance_conf_overdue: "A confidential grievance is overdue. Only its committee can open it",
  file_received: "A file was sent to you",
  file_returned: "A file was returned to you",
  file_overdue: "A file has been held too long",
  task_assigned: "A task was given to you",
  task_due_soon: "A task is due soon",
  task_overdue: "A task is overdue",
  task_comment: "New comment on a task",
  meeting_called: "You are called to a meeting",
  meeting_changed: "A meeting's time or place changed",
  meeting_cancelled: "A meeting was cancelled",
  meeting_minutes: "Minutes were approved",
};
export const notificationText = (kind: string) => NOTIFICATION_TEXT[kind] ?? kind.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

// Minutes as people say them: "45 min", "6 h", "3 days". (Working time when the policy has a calendar.)
export function minutesText(m: number | null | undefined): string {
  if (m === null || m === undefined) return "";
  if (m < 90) return `${m} min`;
  if (m < 60 * 48) return `${Math.round((m / 60) * 10) / 10} h`;
  return `${Math.round((m / 1440) * 10) / 10} days`;
}

export function weeklyText(w: Weekly | null | undefined): string {
  if (!w) return "";
  const on = DAYS.filter(([k]) => (w[k] ?? []).length > 0);
  if (!on.length) return "No working days";
  return on.map(([k, label]) => `${label.slice(0, 3)} ${(w[k] ?? []).map(([a, b]) => `${a}-${b}`).join(", ")}`).join(", ");
}

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const validTime = (s: string) => HM.test(s);

// One "YYYY-MM-DD,Name" per line (a spreadsheet's CSV pasted in). Returns rows and the lines that could not be read.
export function parseHolidays(text: string): { rows: { day: string; name: string }[]; bad: string[] } {
  const rows: { day: string; name: string }[] = [], bad: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^(\d{4}-\d{2}-\d{2})\s*[,;\t]\s*(.{1,120})$/.exec(line) ?? /^(\d{2})[/-](\d{2})[/-](\d{4})\s*[,;\t]\s*(.{1,120})$/.exec(line);
    if (!m) { if (!/^date\b/i.test(line)) bad.push(line); continue; }
    const day = m.length === 3 ? m[1] : `${m[3]}-${m[2]}-${m[1]}`;
    const name = (m.length === 3 ? m[2] : m[4]).replace(/^"|"$/g, "").trim();
    const d = new Date(day + "T00:00:00Z");
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day || !name) { bad.push(line); continue; }
    rows.push({ day, name });
  }
  return { rows, bad };
}
