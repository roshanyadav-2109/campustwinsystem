// Exam duty pay (0934): the duty types CampusTwin's exam cell sends, and how each line's state reads.
export const DUTIES = ["invigilation", "chief", "squad", "relieving", "evaluation", "paper_setting", "moderation"] as const;
export const DUTY_LABEL: Record<string, string> = {
  invigilation: "Invigilation (per session)", chief: "Chief superintendent (per session)", squad: "Squad duty (per session)",
  relieving: "Relieving duty (per session)", evaluation: "Script evaluated (per script)", paper_setting: "Paper set (per paper)", moderation: "Paper moderated (per paper)",
};
export const STATE: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "off" }> = {
  unmatched: { label: "Not matched to an employee", tone: "bad" },
  pending: { label: "Waiting for approval", tone: "warn" },
  approved: { label: "Approved, to pay", tone: "warn" },
  in_payroll: { label: "In a payroll run", tone: "ok" },
  paid: { label: "Paid", tone: "ok" },
  nil: { label: "Nothing to pay", tone: "off" },
};
