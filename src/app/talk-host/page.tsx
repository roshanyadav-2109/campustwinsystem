import { notFound } from "next/navigation";
import { getTalkEntry } from "./entry";
import { TalkSite } from "./site";
import { NotMember } from "./not-member";

// TALK's thread list (talk<short>.campustwin.org/).
export default async function TalkSiteHome() {
  const t = await getTalkEntry();
  if (!t) notFound();
  if (!t.entry.member || !t.entry.school) return <NotMember entry={t.entry} />;
  return <TalkSite school={t.entry.school} view="home" />;
}
