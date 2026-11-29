import { notFound } from "next/navigation";
import { getTalkEntry } from "../../entry";
import { TalkSite } from "../../site";
import { NotMember } from "../../not-member";

// One TALK thread (talk<short>.campustwin.org/t/<id>).
export default async function TalkSiteThread({ params }: { params: Promise<{ id: string }> }) {
  const [t, { id }] = await Promise.all([getTalkEntry(), params]);
  if (!t) notFound();
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) notFound();
  if (!t.entry.member || !t.entry.school) return <NotMember entry={t.entry} />;
  return <TalkSite school={t.entry.school} view="thread" id={n} />;
}
