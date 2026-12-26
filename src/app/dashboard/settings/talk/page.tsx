import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { guardTab } from "@/lib/access";
import { talkRedirect } from "@/lib/talk-host";
import { getSession } from "@/lib/session";
import { SettingsHead } from "@/components/settings/kit";
import { None } from "@/components/student/record-list";
import { TalkSettingsPage as TalkSettings } from "@/components/talk/settings";

// Settings → TALK: the forum's name, who takes part, categories and moderators (colleges and universities only).
export default async function TalkSettingsPage() {
  const denied = await guardTab("/dashboard/settings/talk");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return null;
  if (!session.school.higherEd) return <><SettingsHead title="TALK" /><None art="no-access">TALK is for colleges and universities.</None></>;
  const to = talkRedirect((await headers()).get("host"), session.school.talkHost, "/settings");
  if (to) redirect(to);
  return <TalkSettings title={session.school.talkName ?? "TALK"} />;
}
