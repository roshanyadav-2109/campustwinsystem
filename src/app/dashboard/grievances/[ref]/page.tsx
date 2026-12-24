import { notFound } from "next/navigation";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { day } from "@/components/linkd/request-views";
import { RecordTalk } from "@/components/student/record-talk";
import { replyGrievance, trackLink } from "../actions";

type Stage = { name: string; status: "done" | "current"; due_at: string | null; done_at: string | null };
type Grievance = {
  ref: string; subject: string; description: string | null; status: string; label: string; type: string | null; confidential: boolean;
  created_at: string; resolved_at: string | null; closed_at: string | null; stage_due: string | null; token: string;
  can_reply: boolean; can_reopen: boolean; reopen_until: string | null; answers: { label: string; value: unknown }[]; stages: Stage[];
  messages: { id: number; mine: boolean; name: string; body: string; created_at: string; files: unknown[] }[]; files: unknown[];
};

// One of the person's own named grievances: where it stands, the replies, and a reply or reopen (0905).
export default async function GrievancePage({ params }: { params: Promise<{ ref: string }> }) {
  const denied = await guardTab("/dashboard/grievances");
  if (denied) return denied;
  const ref = decodeURIComponent((await params).ref).slice(0, 40);
  const { data } = await (await createClient()).rpc("grievance_get" as never, { p_ref: ref } as never);
  if (!data) notFound();
  const g = data as unknown as Grievance;
  const link = await trackLink(g.token);
  const files = (g.files?.length ?? 0) + g.messages.reduce((n, m) => n + (m.files?.length ?? 0), 0);
  return (
    <RecordTalk title={g.subject} back={{ href: "/dashboard/grievances", label: "My grievances" }}
      facts={[["Status", g.label], ["Number", g.ref], ["About", g.type], ["Sent", day(g.created_at)], ["Files", files || null], ["Seen by", g.confidential && "The committee only"]]}
      first={{ body: g.description, at: g.created_at }} messages={g.messages} answers={g.answers}
      steps={g.stages.map((s) => ({ name: s.name, now: s.status === "current", done: s.status === "done", note: s.status === "done" ? day(s.done_at) : s.due_at ? `Moves up on ${day(s.due_at)} if not sorted` : "Now" }))}
      actions={link && <a href={link} target="_blank" rel="noreferrer noopener" className="kc-btn kc-btn-subtle kc-btn-md">Add photos or documents</a>}
      reply={g.can_reply ? { reqRef: g.ref, action: replyGrievance, label: g.can_reopen ? `Not sorted? Reply to open it again${g.reopen_until ? `, until ${day(g.reopen_until)}` : ""}` : "Add information" } : null} />
  );
}
