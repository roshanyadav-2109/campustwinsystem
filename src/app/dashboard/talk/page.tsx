import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { guardTab } from "@/lib/access";
import { talkRedirect } from "@/lib/talk-host";
import { getSession } from "@/lib/session";
import { PageHead } from "@/ui/parts";
import { None } from "@/components/student/record-list";
import { TalkHome } from "@/components/talk/talk";

// TALK: the college or university community forum. The page is a shell; the forum loads from the browser (0243).
export default async function TalkPage() {
  const denied = await guardTab("/dashboard/talk");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return null;
  if (!session.school.higherEd) return <div><PageHead title="TALK" /><None art="no-access">For colleges and universities</None></div>;
  // TALK has its own address (talk<short>.campustwin.org)
  const to = talkRedirect((await headers()).get("host"), session.school.talkHost, "/");
  if (to) redirect(to);
  return <TalkHome />;
}
