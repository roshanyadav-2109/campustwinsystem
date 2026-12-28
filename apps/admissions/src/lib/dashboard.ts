import "server-only";
import type { Ctx } from "@/lib/context";
import type { Dash, DashCall } from "@/components/dash/dashboard";
import { loose } from "@/lib/loose";
import type { Option } from "@/components/picker";
import { peopleOptions, sourceOptions } from "@/lib/options";
import { counsellorsOf, programmesOf, sourcesOf } from "@/lib/data";
import { STAGE_NAME } from "@/lib/leads";
import { reached, type Funnel } from "@/lib/funnel";

export type DashQuery = { when?: string; programme?: string; source?: string; owner?: string };
type Row = {
  total: number; today: number; late: number; unassigned: number; stages: Record<string, number>; sources: Dash["sources"]; buckets: string[]; series: Dash["series"];
  latest: { id: number; name: string; programme: string | null; stage: string; source_kind: string | null; source: string | null; owner: string | null; photo: string | null; at: string }[];
  call_first: { id: number; name: string; programme: string | null; points: number; stage: string; draft: boolean; attempts: number; last_contact_at: string | null; next_follow_up_at: string | null; created_at: string }[];
  follow: { id: number; name: string; stage: string; next_follow_up_at: string; kind: string | null; note: string | null }[];
  people: Dash["people"];
};

const DAY = 86400000;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
function ago(ts: string): string {
  const min = Math.max(0, Math.floor((Date.now() - new Date(ts).getTime()) / 60000));
  if (min < 1) return "Just now";
  if (min < 60) return `${min} min ago`;
  if (min < 1440) return `${plural(Math.floor(min / 60), "hour")} ago`;
  return min < 43200 ? `${plural(Math.floor(min / 1440), "day")} ago` : new Date(ts).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}
const istDay = (t: number) => Math.floor((t + 330 * 60000) / DAY);
function due(ts: string): string {
  const t = new Date(ts).getTime(), diff = istDay(t) - istDay(Date.now());
  if (diff < 0) return diff === -1 ? "Yesterday" : `${-diff} days late`;
  return diff === 1 ? "Tomorrow" : new Date(ts).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
}
/** Why this person is high in the list, and what to do: plain rules on what is recorded, nothing guessed. */
function reason(c: Row["call_first"][number]): Pick<DashCall, "why" | "act"> {
  if (c.draft) return { why: "Application half filled", act: "Call to finish the application" };
  if (c.next_follow_up_at && new Date(c.next_follow_up_at).getTime() < Date.now()) return { why: "Follow-up is late", act: "Call now" };
  if (!c.last_contact_at) return { why: `Enquired ${ago(c.created_at).toLowerCase()}, not called yet`, act: "Make the first call" };
  if (c.stage === "visited") return { why: "Has seen the campus", act: "Call to start the application" };
  if (c.stage === "visit_booked") return { why: "Campus visit booked", act: "Call to confirm the visit" };
  if (c.attempts > 1) return { why: `Tried ${c.attempts} times`, act: "Try at another time" };
  return { why: `${STAGE_NAME[c.stage]}, last contact ${ago(c.last_contact_at).toLowerCase()}`, act: "Call to know their decision" };
}
const NEXT: Record<string, string> = { new: "Make the first call", visit_booked: "Campus visit" };

const id = (v?: string) => (v && /^\d{1,15}$/.test(v) ? Number(v) : null);
const uuid = (v?: string) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : null);

async function extraOf(ctx: Ctx): Promise<Dash["extra"]> {
  const db = loose(ctx.db);
  if (ctx.isHead) return { n: Number((await db.from("feed_intake").select("id", { count: "exact", head: true }).eq("org_id", ctx.org.id).eq("status", "new")).count ?? 0), t: "Leads to check", href: "/leads/feeds" };
  if (!ctx.isCounsellor) return undefined;
  const { data } = await db.rpc("my_tasks", { p_org: ctx.org.id, p_all: false });
  return { n: ((data ?? []) as { due_at: string }[]).filter((t) => istDay(new Date(t.due_at).getTime()) <= istDay(Date.now())).length, t: "Tasks today", href: "/tasks" };
}

/** Everything on the dashboard, in one database call (adm.dashboard, 1164). */
export async function dashboardOf(ctx: Ctx, q: DashQuery): Promise<Dash | null> {
  const days = q.when === "7" || q.when === "30" ? Number(q.when) : null, programme = id(q.programme), source = id(q.source), owner = uuid(q.owner);
  const db = loose(ctx.db);
  const [{ data }, programmes, sources, team, extra] = await Promise.all([
    db.rpc("dashboard", { p_org: ctx.org.id, p_days: days, p_programme: programme, p_source: source, p_owner: owner }),
    programmesOf(ctx), sourcesOf(ctx), ctx.isHead ? counsellorsOf(ctx) : Promise.resolve([]), extraOf(ctx),
  ]);
  if (!data) return null;
  const r = data as Row, f = { stages: r.stages } as Funnel;
  const steps = Object.fromEntries(["contacted", "interested", "visited", "applied", "admitted"].map((s) => [s, reached(f, s)]));
  return {
    today: r.today, late: r.late, unassigned: r.unassigned, extra, reached: { new: r.total, ...steps },
    sources: r.sources, buckets: r.buckets, series: r.series, people: r.people,
    latest: r.latest.map((l) => ({ id: l.id, name: l.name, programme: l.programme, stage: l.stage, source: l.source ? { kind: l.source_kind ?? "other", name: l.source } : null, owner: l.owner, ownerPhoto: l.photo, ago: ago(l.at) })),
    callFirst: r.call_first.map((c) => ({ id: c.id, name: c.name, programme: c.programme, score: c.points, ...reason(c) })),
    follow: r.follow.map((x) => ({ id: x.id, name: x.name, kind: x.stage === "visit_booked" ? "visit" : x.kind === "whatsapp" ? "whatsapp" : "call", text: x.note?.trim() || NEXT[x.stage] || STAGE_NAME[x.stage], when: due(x.next_follow_up_at), late: new Date(x.next_follow_up_at).getTime() < Date.now() })),
    filters: [
      { name: "when", label: "Dates", icon: "attendance", value: days ? String(days) : "", options: [["", "This admission year"], ["30", "Last 30 days"], ["7", "Last 7 days"]] },
      { name: "programme", label: "Programme", icon: "classes", value: programme ? String(programme) : "", options: [["", "All programmes"], ...programmes.map((p): [string, string] => [String(p.id), p.name])] },
      { name: "source", label: "Source", icon: "announcements", value: source ? String(source) : "", options: [["", "All sources"], ...sourceOptions(sources)] },
      ...(ctx.isHead ? [{ name: "owner", label: "Counsellor", icon: "team" as const, value: owner ?? "", options: [["", "All counsellors"], ...peopleOptions(team)] as Option[] }] : []),
    ],
  };
}
