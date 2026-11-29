import { notFound } from "next/navigation";
import { getTalkEntry } from "../entry";
import { TalkSite } from "../site";
import { NotMember } from "../not-member";

// TALK settings on its own site (the institution's admins; the database refuses everyone else).
export default async function TalkSiteSettings() {
  const t = await getTalkEntry();
  if (!t) notFound();
  if (!t.entry.member || !t.entry.school) return <NotMember entry={t.entry} />;
  return <TalkSite school={t.entry.school} view="settings" />;
}
