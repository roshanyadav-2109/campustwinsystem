import { notFound } from "next/navigation";
import { getTalkEntry } from "../entry";
import { TalkLogin } from "./talk-login";

// TALK's own sign-in page: the same Google / Microsoft sign-in as the ERP, coming back to this address.
export default async function TalkSiteLogin() {
  const t = await getTalkEntry();
  if (!t) notFound();
  return <TalkLogin name={t.entry.name ?? "TALK"} description={t.entry.description ?? ""} university={!!t.entry.university} />;
}
