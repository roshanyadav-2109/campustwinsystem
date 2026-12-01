import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, linkCls } from "@/components/ui";
import { ChatThread } from "@/components/chat-thread";
import { sendMessage, reportMessage, blockMember } from "../../engage-actions";

export const metadata = { title: "Conversation" };

export default async function Thread({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, org, memberId } = await requireSetUp();
  const n = Number(id);
  if (!memberId || !Number.isInteger(n)) notFound();
  const l = loose(db);
  const [{ data: msgs, error }, { data: threads }] = await Promise.all([l.rpc("chat_messages", { p_org: org.id, p_thread: n, p_after: 0, p_limit: 100 }), l.rpc("chat_threads", { p_org: org.id })]);
  if (error) notFound();
  const t = ((threads ?? []) as { id: number; kind: string; title: string | null; other_id: number | null }[]).find((x) => x.id === n);
  return (
    <div className="max-w-3xl">
      <PageHeader title={t?.title ?? "Conversation"} sub={<Link href="/messages" className={linkCls}>All conversations</Link>} />
      <ChatThread thread={n} initial={msgs ?? []} send={sendMessage} report={reportMessage} block={blockMember} canBlockId={t?.kind === "direct" ? t.other_id : null} />
    </div>
  );
}
