import Link from "next/link";
import { chatDb } from "@/lib/chat";
import { getCtx } from "@/lib/context";
import { PageHeader, Empty } from "@/components/ui";
import { ChatApp } from "./chat-app";

export const metadata = { title: "Chat" };

export default async function ChatPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { c } = await searchParams;
  const { ldb, org } = await chatDb();
  const { data, error } = await ldb.rpc("chat_inbox", { p_org: org });
  const ctx = await getCtx();
  const open = c && /^\d{1,15}$/.test(c) ? Number(c) : null;
  return (
    <div>
      <PageHeader title="Chat">
        {ctx.isAdmin && <Link href="/chat/settings" className="text-[13px] font-medium text-cx-link hover:underline">Chat rules</Link>}
      </PageHeader>
      {error || !data ? <Empty>Chat could not be opened. Please reload the page. {error?.message}</Empty> : <ChatApp initial={data} openId={open} />}
    </div>
  );
}
