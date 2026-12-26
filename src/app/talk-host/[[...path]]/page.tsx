import { notFound } from "next/navigation";
import { BASE_DOMAIN } from "@/lib/talk-host";
import { getTalkEntry } from "../entry";
import { NotMember } from "../not-member";
import { TalkApp } from "@/components/talk/app";

// Every TALK page (talk<short>.campustwin.org/, /t/<id>, /s/<id>, /d/<id> (a doubt), /activity, /bookmarks, /people, /find (search), /me,
// /insights, /settings, /w, /w/mentions, /w/insights). The server sends only the shell: one database call (who is
// signing in, cached per request) and no data; the app reads everything from the browser and moves between screens
// with pushState, so a click inside TALK never costs a Worker request.
export default async function TalkSitePage() {
  const t = await getTalkEntry();
  if (!t) notFound();
  if (!t.entry.member || !t.entry.school) return <NotMember entry={t.entry} />;
  return (
    <TalkApp school={t.entry.school} person={t.entry.person ?? ""} erp={`https://${t.entry.school}${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE_DOMAIN}/dashboard`}
      campusName={(t.entry.school_name ?? "").replace(/ Campus$/, "")} />
  );
}
