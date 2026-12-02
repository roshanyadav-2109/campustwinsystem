// Labels and small helpers for statutory cases (package D).
export const OWNER_LABEL: Record<string, string> = {
  agent: "Help desk staff", team_lead: "Team lead", committee_member: "Committee", ombudsperson: "Ombudsperson",
};
export const OUTCOME_LABEL: Record<string, string> = {
  upheld: "Upheld", partly_upheld: "Partly upheld", rejected: "Rejected", referred: "Referred", notified: "Notified", appeal_filed: "Appeal filed",
  window_lapsed: "No appeal made", modified: "Modified", dismissed: "Dismissed", completed: "Completed", sent: "Sent", reply_received: "Reply received",
  no_reply: "No reply", settled: "Settled", declined: "Declined", not_attempted: "Not attempted", established: "Established", not_established: "Not established",
  action_taken: "Action taken", no_action_needed: "No action needed", action_recorded: "Action recorded", reported: "Reported",
};
export const outcomeText = (o: string | null | undefined) => (o ? OUTCOME_LABEL[o] ?? o.replace(/_/g, " ") : "");
export const CAPACITY = ["presiding", "member", "secretary", "investigator", "counsellor", "observer"] as const;
export const EVENT_LABEL: Record<string, string> = {
  legal_hold_on: "Put on legal hold", legal_hold_off: "Legal hold ended",
  case_started: "Case started", stage_started: "Stage opened", decision: "Decision recorded", decision_superseded: "Decision superseded", case_closed: "Case closed",
  member_added: "Person named on the case", member_removed: "Person removed from the case", recused: "Member stepped back", routed: "Routed to a committee",
  break_glass: "Emergency read access by the platform owner", exported: "Case file exported", stage_overdue: "Deadline passed", requester_action: "Requester action",
};
export type Stage = {
  id: number; seq: number; step_key: string; step_name: string; owner_role: string; is_appeal: boolean; started_at: string; due_at: string | null;
  rule_verified: boolean | null; checklist: { key: string; label: string; required: boolean }[]; decision: string | null; reasons: string | null;
  decided_by: string | null; decided_at: string | null; completed_at: string | null; overdue_at: string | null; superseded_by: number | null; supersedes: number | null;
};
