// Mentorship wording and small helpers. The matching itself runs in the database (alum.mentor_suggest: topic match 5 each exact and
// 2 partial, same programme 2, same industry 2, same city 1; only active mentors with room), so scores are never computed here.
export const PAIR_LABEL: Record<string, string> = { requested: "Waiting for the mentor", active: "Active", completed: "Completed", ended: "Ended", declined: "Declined" };
export const MODE_LABEL: Record<string, string> = { online: "Online", phone: "Phone", in_person: "In person" };
export const SESSION_LABEL: Record<string, string> = { planned: "Planned", done: "Done", cancelled: "Cancelled", missed: "Missed" };
export const TOPIC_IDEAS = ["Career choices", "Higher studies", "Interview preparation", "Starting a business", "Switching industry", "Research", "Moving abroad", "Leadership"];

/** Comma-separated topics typed by a person into a clean list (at most 12). */
export const parseTopics = (s: string) => [...new Set(s.split(/[,\n]/).map((x) => x.trim().toLowerCase()).filter(Boolean))].slice(0, 12);
