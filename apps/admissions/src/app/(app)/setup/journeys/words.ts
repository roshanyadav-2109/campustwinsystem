// Plain words for automatic follow-ups (1053).
export const TRIGGERS: [string, string][] = [
  ["new_enquiry", "A new enquiry comes in"], ["stage", "An enquiry moves to a stage"], ["form_started", "An application form is started"],
  ["offer_made", "An offer is made"], ["event_registered", "Someone registers for an event"],
];
export const TRIGGER_NAME: Record<string, string> = Object.fromEntries(TRIGGERS);
export const STOPS: [string, string][] = [["applied", "They apply"], ["paid", "They pay the fee"], ["opted_out", "They ask not to be contacted"], ["lost", "They are marked lost"], ["admitted", "They are admitted"]];
export const STEP_KINDS: [string, string][] = [
  ["send", "Send message"], ["wait", "Wait"], ["task", "Give a task to the counsellor"], ["stage", "Move to stage"], ["owner", "Give to a counsellor"],
  ["branch", "If ... then ..."], ["stop", "Stop"],
];
export const STEP_NAME: Record<string, string> = Object.fromEntries(STEP_KINDS);
export const CHECKS: [string, string][] = [
  ["opened", "they opened or read a message"], ["replied", "they replied or called back"], ["applied", "they applied"], ["paid", "they paid the fee"],
  ["stage", "their stage is"], ["temperature", "they are (hot, warm, cold)"], ["city", "their city is"],
];
export const CHECK_NAME: Record<string, string> = Object.fromEntries(CHECKS);
export const RUN_STATE: Record<string, string> = { running: "Going on", paused: "Paused", done: "Finished", stopped: "Stopped" };
