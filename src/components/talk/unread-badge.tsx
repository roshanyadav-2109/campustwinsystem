"use client";
import { useEffect, useState } from "react";
import { unreadCount } from "@/lib/talk-live";

// Followed TALK threads with something new, beside TALK in the menu (one small call from the browser).
export function TalkUnreadBadge() {
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    unreadCount().then((r) => { if (live && r.ok) setN(Number(r.data) || 0); });
    return () => { live = false; };
  }, []);
  if (!n) return null;
  return <span className="ml-auto rounded-full bg-[#0F6CBD] px-1.5 text-[11px] font-semibold leading-5 text-white" aria-label={`${n} unread`}>{n > 99 ? "99+" : n}</span>;
}
