import { notFound } from "next/navigation";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { PageHead } from "@/ui/parts";
import { FactBlocks, Facts, None } from "@/components/student/record-list";
import { Thread } from "@/components/student/thread";
import { REQ_STATUS, showValue, when } from "@/components/linkd/request-views";
import { ReplyForm } from "@/components/linkd/request-forms";
import { replyRequest } from "../actions";

type Ticket = {
  id: number; ref: string; subject: string; description: string | null; status: string; priority: string; type: string | null; team: string | null;
  requester: string; requester_kind: string | null; created_at: string; due: string | null; files: number;
  answers: { label: string; value: unknown }[];
  messages: { id: number; from: string; name: string; body: string; at: string }[];
};

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const denied = await guardTab("/dashboard/requests");
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const { data } = await (await createClient()).rpc("desk_req_get" as never, { p_product: "campustwin", p_org: null, p_ticket: id } as never);
  if (!data) notFound();
  const t = data as unknown as Ticket;
  const posts = [...(t.description ? [{ id: "first" as string | number, name: t.requester, at: when(t.created_at), body: t.description }] : []),
    ...t.messages.map((m) => ({ id: m.id as string | number, name: m.name, at: when(m.at), body: m.body, reply: m.from === "agent" }))];
  return (
    <div>
      <PageHead title={t.subject} back={{ href: "/dashboard/requests", label: "Requests" }} />
      <FactBlocks facts={[["Status", REQ_STATUS[t.status] ?? t.status], ["From", `${t.requester}${t.requester_kind ? `, ${t.requester_kind}` : ""}`], ["Number", t.ref], ["Sent", when(t.created_at)], ["Due", when(t.due)], ["Type", t.type], ["Queue", t.team], ["Priority", t.priority !== "normal" && t.priority], ["Files", t.files > 0 && `${t.files}, open in Eternity Desk`]]} />
      <div className={t.answers.length ? "grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]" : ""}>
        <section className="space-y-5" aria-label="Conversation">
          {posts.length ? <Thread posts={posts} /> : <None art="no-messages">No messages yet.</None>}
          {t.status !== "closed" && <ReplyForm id={t.id} status={REQ_STATUS[t.status] ?? t.status} action={replyRequest} />}
        </section>
        {t.answers.length > 0 && <section><h2 className="t-h2 mb-3 text-ink-900">What they filled in</h2><Facts facts={t.answers.map((a) => [a.label, showValue(a.value) || "Not filled in"])} /></section>}
      </div>
    </div>
  );
}
