"use client";
import { useEffect, useRef, useState } from "react";
import { useLive } from "@/lib/live";
import { usePathname } from "next/navigation";
import { NavLink } from "@/components/nav-link";
import type { IconName } from "@/components/icons";

// The Chat entry in the sidebar with its unread badge. It asks when the page opens, every 45 s while the tab is in view (20 s on
// the chat pages), and at once when a conversation of this person changes (live signal "chat:<id>"). The regular asking stays:
// new Desk conversations reach HR people who are not yet among their members, so no signal reaches them.
export function ChatNavLink({ href, icon, label, on }: { href: string; icon: IconName; label: string; on: boolean }) {
  const [n, setN] = useState(0);
  const path = usePathname();
  const askNow = useRef<() => void>(() => {});
  useLive(["chat:*"], () => askNow.current());
  useEffect(() => {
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
  }, [path]);
  return (
    <div className="relative shrink-0">
      <NavLink href={href} icon={icon} label={label} on={on} />
      {n > 0 && <span aria-label={`${n} unread`} className="pointer-events-none absolute right-2 top-1/2 min-w-[18px] -translate-y-1/2 rounded-full bg-cx-text px-1 text-center text-[11px] font-semibold leading-[18px] text-white">{n >= 100 ? "99+" : n}</span>}
    </div>
  );
}
