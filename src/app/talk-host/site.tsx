"use client";
import { setTalkSite } from "@/lib/talk-live";
import { TalkHome } from "@/components/talk/talk";
import { TalkThread } from "@/components/talk/thread";
import { TalkSettingsCard } from "@/components/talk/settings";

// The forum on its own site: every call names the institution the person takes part from.
export function TalkSite({ school, view, id }: { school: string; view: "home" | "thread" | "settings"; id?: number }) {
  setTalkSite(school);
  if (view === "thread" && id) return <TalkThread id={id} />;
  if (view === "settings") return <div className="space-y-4"><h1 className="text-[22px] font-semibold text-ink-900">Settings</h1><TalkSettingsCard /></div>;
  return <TalkHome />;
}
