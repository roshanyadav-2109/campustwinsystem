"use client";
import { useCallback, useEffect, useState } from "react";
import { unreadCount } from "@/lib/talk-live";
import { useLive } from "@/lib/live";

// Followed TALK threads with something new, beside TALK in the menu (one small call from the browser when the page opens, and
// again whenever a followed thread gets a reply: live signal "talk").
export function TalkUnreadBadge() {
  const [n, setN] = useState(0);
  const load = useCallback(async () => {
    const r = await unreadCount();
    if (r.ok) setN(Number(r.data) || 0);
  }, []);
  useEffect(() => {
    let live = true;
    unreadCount().then((r) => { if (live && r.ok) setN(Number(r.data) || 0); });
    return () => { live = false; };
  }, []);
  useLive(["talk"], () => { void load(); });
  if (!n) return null;
  return <span className="ml-auto rounded-full bg-[#c8102e] px-1.5 text-[11px] font-semibold leading-5 text-white" aria-label={`${n} unread`}>{n > 99 ? "99+" : n}</span>;
}
