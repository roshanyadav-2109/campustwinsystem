"use client";
import Link from "next/link";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/components/icons";

// Sidebar entry. Selected = a light green fill, as Cashfree marks the open page in its colour (owner, 25 Dec 2026).
export function NavLink({ href, icon, label, exact }: { href: string; icon: IconName; label: string; exact?: boolean }) {
  const path = usePathname();
  const on = exact ? path === href : path === href || path.startsWith(href + "/");
  return (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={`flex shrink-0 items-center gap-3 rounded-[9px] px-3 py-2 text-[13.5px] transition-colors ${
        on ? "bg-[#e7f9ee] font-semibold text-[#0b6b34]" : "text-[#3f444d] hover:bg-[#f3f4f6] hover:text-cx-text"
      }`}
    >
      <Icon name={icon} size={18} className="shrink-0" />
      <span className="truncate">{label}</span>
    </Link>
  );
}

/** A parent item in the sidebar with a down arrow (owner, 25 Dec 2026): it opens and closes its pages. The group holding
 *  the open page starts open; a person's choice stays until they leave the page. */
export function NavGroup({ label, icon, hrefs, children }: { label: string; icon: IconName; hrefs: string[]; children: React.ReactNode }) {
  const path = usePathname();
  const holds = hrefs.some((h) => path === h || path.startsWith(h + "/"));
  const [open, setOpen] = useState<boolean | null>(null);
  const shown = open ?? holds;
  return (
    <div className="lg:mt-1">
      <button type="button" onClick={() => setOpen(!shown)} aria-expanded={shown}
        className={`hidden w-full items-center gap-3 rounded-[9px] px-3 py-2 text-left text-[13.5px] transition-colors hover:bg-[#f3f4f6] lg:flex ${holds ? "font-semibold text-cx-text" : "text-[#3f444d]"}`}>
        <Icon name={icon} size={18} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <Icon name="chevron-down" size={14} className={`shrink-0 transition-transform duration-200 ${shown ? "rotate-180" : ""}`} />
      </button>
      <div className={`flex gap-1 lg:mt-0.5 lg:block lg:space-y-0.5 lg:pl-[30px] lg:[&_a>svg]:hidden ${shown ? "" : "lg:hidden"}`}>{children}</div>
    </div>
  );
}
