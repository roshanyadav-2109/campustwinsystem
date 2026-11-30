"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { NavLink } from "@/components/nav-link";
import type { IconName } from "@/components/icons";

// The Chat entry in the sidebar with its unread badge. It asks once when the page opens, then every 45 s while the tab is in view
// (and not at all on the chat page itself, which polls on its own).
export function ChatNavLink({ href, icon, label }: { href: string; icon: IconName; label: string }) {
  const [n, setN] = useState(0);
  const path = usePathname();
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
    ask();
    const t = setInterval(ask, path.startsWith("/chat") ? 20000 : 45000);
    return () => { live = false; clearInterval(t); };
  }, [path]);
  return (
    <div className="relative shrink-0">
      <NavLink href={href} icon={icon} label={label} />
      {n > 0 && <span aria-label={`${n} unread`} className="pointer-events-none absolute right-2 top-1/2 min-w-[18px] -translate-y-1/2 rounded-full bg-cx-text px-1 text-center text-[11px] font-semibold leading-[18px] text-white">{n >= 100 ? "99+" : n}</span>}
    </div>
  );
}
