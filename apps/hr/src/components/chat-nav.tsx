"use client";
import { useEffect, useRef, useState } from "react";
import { useLive } from "@/lib/live";
import { usePathname } from "next/navigation";

// How many chat messages wait, for the badge on Chat in the menu. It asks when the page opens, every 45 s while the tab is in view (20 s on
// the chat pages), and at once when a conversation of this person changes (live signal "chat:<id>"). The regular asking stays:
// new Desk conversations reach HR people who are not yet among their members, so no signal reaches them.
export function useUnread(on: boolean) {
  const [n, setN] = useState(0);
  const path = usePathname();
  const askNow = useRef<() => void>(() => {});
  useLive(["chat:*"], () => askNow.current());
  useEffect(() => {
    if (!on) return;
    let live = true;
    const ask = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const r = await fetch("/api/chat?op=unread", { cache: "no-store" });
        if (!r.ok) return;
        const d = await r.json();
        if (live) setN(Number(d.unread ?? 0) + Number(d.desk ?? 0));
      } catch { /* try again later */ }
    };
    askNow.current = () => { void ask(); };
    ask();
    const t = setInterval(ask, path.startsWith("/chat") ? 20000 : 45000);
    return () => { live = false; askNow.current = () => {}; clearInterval(t); };
  }, [path, on]);
  return n;
}
