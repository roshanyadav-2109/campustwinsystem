import Link from "next/link";
import { notFound } from "next/navigation";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Answers, Thread, day } from "@/components/linkd/request-views";
import { GrievanceReplyForm } from "@/components/grievances/grievance-form";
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
    <div className="max-w-3xl space-y-4">
      <PageHeader title={g.subject} description={`${g.ref}${g.type ? `, ${g.type}` : ""}, raised ${day(g.created_at)}`} />
      <p className="text-[13px]"><Link href="/dashboard/grievances" className="text-[#2a5ee0] hover:underline">Back to my grievances</Link></p>
      <Card>
        <CardHeader title={g.label} />
        <CardBody className="space-y-3">
          {g.stages.length > 0 && (
            <ol className="space-y-1.5 text-[13.5px]" aria-label="Where it stands">
              {g.stages.map((s, i) => (
                <li key={i} className="flex flex-wrap justify-between gap-3">
                  <span className={s.status === "current" ? "font-medium text-ink-900" : "text-ink-700"}>{s.name}</span>
                  <span className="text-ink-500">{s.status === "done" ? (s.done_at ? `Done ${day(s.done_at)}` : "Done") : s.due_at ? `Moves up on ${day(s.due_at)} if not sorted` : "Now"}</span>
                </li>
              ))}
            </ol>
          )}
          {g.confidential && <p className="text-[13px] text-ink-500">Only the committee that handles this can read it.</p>}
          <Answers answers={g.answers} />
        </CardBody>
      </Card>
      <Thread first={g.description} firstName="You" firstAt={g.created_at}
        messages={g.messages.map((m) => ({ id: m.id, name: m.name, body: m.body, at: m.created_at, mine: m.mine, staff: !m.mine }))} />
      {g.can_reply && (
        <Card>
          <CardHeader title={g.can_reopen ? "Not sorted? Reply to reopen it" : "Add information"} />
          <CardBody className="space-y-2">
            {g.can_reopen && g.reopen_until && <p className="text-[13px] text-ink-500">You can reopen it until {day(g.reopen_until)}.</p>}
            <GrievanceReplyForm reqRef={g.ref} action={replyGrievance} />
          </CardBody>
        </Card>
      )}
      {link && (
        <p className="text-[13px] text-ink-500">
          {files > 0 ? `${files} file${files === 1 ? "" : "s"} on this grievance. ` : ""}
          <a href={link} target="_blank" rel="noreferrer noopener" className="text-[#2a5ee0] hover:underline">Add photos or documents</a> on the grievance&apos;s own page.
        </p>
      )}
    </div>
  );
}
