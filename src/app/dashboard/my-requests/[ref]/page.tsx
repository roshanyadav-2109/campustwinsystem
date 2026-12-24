import Link from "next/link";
import { notFound } from "next/navigation";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Answers, Thread, MY_STATUS, day } from "@/components/linkd/request-views";
import { MyReplyForm } from "@/components/linkd/request-forms";
import { getSession } from "@/lib/session";
import { RecordTalk } from "@/components/student/record-talk";
import { replyMyRequest } from "../actions";

type MyTicket = {
  ref: string; subject: string; description: string | null; status: string; type: string | null; created_at: string; expected_by: string | null;
  can_reply: boolean; can_reopen: boolean; answers: { label: string; value: unknown }[]; stages: { name?: string }[];
  messages: { id: number; mine: boolean; name: string; body: string; created_at: string }[];
};

export default async function MyRequestPage({ params }: { params: Promise<{ ref: string }> }) {
  const denied = await guardTab("/dashboard/my-requests");
  if (denied) return denied;
  const ref = decodeURIComponent((await params).ref).slice(0, 40);
  const { data } = await (await createClient()).rpc("desk_my_request_get" as never, { p_product: "campustwin", p_org: null, p_ref: ref } as never);
  if (!data) notFound();
  const t = data as unknown as MyTicket;
  if ((await getSession())?.role === "student") {
    const steps = (t.stages ?? []).map((s) => s.name).filter(Boolean) as string[];
    return (
      <RecordTalk title={t.subject} back={{ href: "/dashboard/my-requests", label: "My requests" }}
        facts={[["Status", MY_STATUS[t.status] ?? t.status], ["Number", t.ref], ["Type", t.type], ["Sent", day(t.created_at)], ["Expected by", day(t.expected_by)]]}
        first={{ body: t.description, at: t.created_at }} messages={t.messages} answers={t.answers} steps={steps.map((name) => ({ name }))}
        reply={t.can_reply ? { reqRef: t.ref, action: replyMyRequest, label: t.can_reopen ? "Not sorted? Reply to open it again" : "Add information" } : null} />
    );
  }
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title={t.subject} description={`${t.ref}${t.type ? ` ${t.type}` : ""} raised ${day(t.created_at)}`} />
      <p className="text-[13px]"><Link href="/dashboard/my-requests" className="text-[#2a5ee0] hover:underline">Back to my requests</Link></p>
      <Card>
        <CardHeader title={MY_STATUS[t.status] ?? t.status} />
        <CardBody className="space-y-2">
          {t.expected_by && <p className="text-[13px] text-ink-500">Expected by {day(t.expected_by)}</p>}
          <Answers answers={t.answers} />
          {(t.stages ?? []).length > 0 && <p className="text-[13px] text-ink-500">Stages: {t.stages.map((s) => s.name).filter(Boolean).join(" → ")}</p>}
        </CardBody>
      </Card>
      <Thread first={t.description} firstName="You" firstAt={t.created_at}
        messages={t.messages.map((m) => ({ id: m.id, name: m.name, body: m.body, at: m.created_at, mine: m.mine, staff: !m.mine }))} />
      {t.can_reply && (
        <Card>
          <CardHeader title={t.can_reopen ? "Not sorted? Reply to reopen it" : "Add information"} />
          <CardBody><MyReplyForm reqRef={t.ref} action={replyMyRequest} /></CardBody>
        </Card>
      )}
    </div>
  );
}
