// The queue views shared by the request list and the "next request" jump, so both list the same requests in the same order.
export const VIEW_KEYS = ["mine", "myteams", "unassigned", "replied", "overdue", "waiting", "hold", "open", "recent", "all"] as const;
export type ViewKey = (typeof VIEW_KEYS)[number];
export const isView = (v: unknown): v is ViewKey => typeof v === "string" && (VIEW_KEYS as readonly string[]).includes(v);

const OPEN = "(resolved,closed)";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applyView(q: any, view: ViewKey, myTeams: number[], userId: string) {
  const now = new Date().toISOString();
  if (view === "mine") return q.eq("assignee_id", userId).not("status", "in", OPEN);
  if (view === "myteams") return q.is("assignee_id", null).in("team_id", myTeams.length ? myTeams : [-1]).not("status", "in", OPEN);
  if (view === "unassigned") return q.is("assignee_id", null).not("status", "in", OPEN);
  if (view === "replied") return q.eq("needs_attention", true).not("status", "in", OPEN);
  if (view === "overdue") return q.not("status", "in", OPEN).or(`resolve_by.lt.${now},and(first_response_at.is.null,respond_by.lt.${now})`);
  if (view === "waiting") return q.eq("status", "waiting");
  if (view === "hold") return q.eq("status", "on_hold");
  if (view === "open") return q.not("status", "in", OPEN);
  if (view === "recent") return q.in("status", ["resolved", "closed"]).gte("updated_at", new Date(Date.now() - 2 * 864e5).toISOString());
  return q;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function orderView(q: any, view: ViewKey) {
  const byDeadline = view === "overdue" || view === "mine" || view === "myteams";
  return q.order(byDeadline ? "resolve_by" : "created_at", { ascending: byDeadline }).order("id", { ascending: false });
}
