import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { guardTab } from "@/lib/access";
import { talkRedirect } from "@/lib/talk-host";
import { getSession } from "@/lib/session";
import { EmptyState } from "@/components/ui/empty";
import { TalkHome } from "@/components/talk/talk";

// TALK: the college or university community forum. The page is a shell; the forum loads from the browser (0243).
export default async function TalkPage() {
  const denied = await guardTab("/dashboard/talk");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return null;
  if (!session.school.higherEd) return <EmptyState art="nothing-yet" title="For colleges and universities" />;
  // TALK has its own address (talk<short>.campustwin.org)
  const to = talkRedirect((await headers()).get("host"), session.school.talkHost, "/");
  if (to) redirect(to);
  return <TalkHome />;
}
