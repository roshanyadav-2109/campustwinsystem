"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

// Sub-navigation for the banking screens.
export function BankTabs({ tabs }: { tabs: [string, string][] }) {
  const path = usePathname();
  return (
    <nav className="mb-4 flex gap-1 overflow-x-auto border-b border-cx-line pb-px">
      {tabs.map(([href, label]) => {
        const on = href === "/bank" ? path === "/bank" : path === href || path.startsWith(href + "/");
        return (
          <Link key={href} href={href} aria-current={on ? "page" : undefined}
            className={`shrink-0 border-b-2 px-3 py-2 text-[13.5px] ${on ? "border-cx-text font-medium text-cx-text" : "border-transparent text-cx-muted hover:text-cx-text"}`}>{label}</Link>
        );
      })}
    </nav>
  );
}
