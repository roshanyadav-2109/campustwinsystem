import Link from "next/link";
import { notFound } from "next/navigation";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Answers, Thread, REQ_STATUS, when } from "@/components/linkd/request-views";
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
  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title={t.subject} description={`${t.ref} · from ${t.requester}${t.requester_kind ? ` (${t.requester_kind})` : ""} · ${when(t.created_at)}`} />
      <p className="text-[13px]"><Link href="/dashboard/requests" className="text-[#2a5ee0] hover:underline">Back to requests</Link></p>
      <Card>
        <CardHeader title={REQ_STATUS[t.status] ?? t.status} />
        <CardBody className="space-y-3">
          <p className="text-[12.5px] text-ink-500">{[t.type, t.team, t.priority !== "normal" ? `${t.priority} priority` : null, t.due ? `due ${when(t.due)}` : null].filter(Boolean).join(" · ")}</p>
          <Answers answers={t.answers} />
          {t.files > 0 && <p className="text-[12.5px] text-ink-500">{t.files} attached file{t.files === 1 ? "" : "s"}: open them in Eternity Desk.</p>}
        </CardBody>
      </Card>
      <Thread first={t.description} firstName={t.requester} firstAt={t.created_at}
        messages={t.messages.map((m) => ({ id: m.id, name: m.name, body: m.body, at: m.at, mine: false, staff: m.from === "agent" }))} />
      {t.status !== "closed" && (
        <Card>
          <CardHeader title="Reply" />
          <CardBody><ReplyForm id={t.id} status={t.status} action={replyRequest} /></CardBody>
        </Card>
      )}
    </div>
  );
}
