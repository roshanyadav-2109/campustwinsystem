"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

type Tab = { href: string; label: string; exact?: boolean };
const ROWS: Record<string, Tab[]> = {
  "/settings": [
    { href: "/settings/institution", label: "Institution" },
    { href: "/settings/sessions", label: "Sessions" },
    { href: "/settings/fees", label: "Fees" },
    { href: "/settings/offers", label: "Offers" },
    { href: "/settings/channels", label: "Messages and links" },
    { href: "/settings/connectors", label: "Connect your accounts" },
    { href: "/settings/team", label: "Team and roles" },
    { href: "/settings/developer", label: "Developer" },
    { href: "/settings/access-log", label: "Access log" },
    { href: "/settings/audit", label: "Audit trail" },
  ],
  "/messages": [
    { href: "/messages", label: "Templates", exact: true },
    { href: "/messages/send", label: "Send to many" },
    { href: "/messages/outbox", label: "Sent and waiting" },
  ],
  "/reports": [
    { href: "/reports", label: "Overview", exact: true },
    { href: "/reports/sources", label: "Sources" },
    { href: "/reports/cohorts", label: "Weeks" },
    { href: "/reports/counsellors", label: "Counsellors" },
    { href: "/reports/ads", label: "Ads" },
    { href: "/reports/custom", label: "Make a report" },
  ],
};

// The pages of Settings, Messages and Reports as a row in the coloured band, never on the white page (owner, 30 Dec 2026).
export function FrameTabs({ head, office }: { head: boolean; office: boolean }) {
  const path = usePathname(), at = Object.keys(ROWS).find((k) => path === k || path.startsWith(k + "/"));
  // on a narrow screen the open tab is brought into sight
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => { const r = row.current, t = r?.querySelector<HTMLElement>("[aria-current=page]"); if (r && t) r.scrollLeft += t.getBoundingClientRect().left - r.getBoundingClientRect().left - (r.clientWidth - t.offsetWidth) / 2; }, [path]);
  if (!at || !(at === "/reports" ? office : head)) return null;
  return (
    <nav aria-label="Pages" className="flex px-1.5 pb-2 sm:px-3 lg:pl-24 print:hidden">
      <div ref={row} className="flex min-w-0 gap-x-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {ROWS[at].map((t) => {
          const on = path === t.href || (!t.exact && path.startsWith(t.href + "/"));
          return <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined} className={`flex h-9 shrink-0 items-center whitespace-nowrap rounded-lg px-3 text-[14px] text-white transition-colors ${on ? "bg-white/20 font-medium" : "hover:bg-white/10"}`}>{t.label}</Link>;
        })}
      </div>
    </nav>
  );
}
