"use client";
import Link from "next/link";
import { useState } from "react";
import { Icon, type IconName } from "@/components/icons";

// Sidebar entry. Selected = light fill and bold text.
export function NavLink({ href, icon, label, on }: { href: string; icon: IconName; label: string; on: boolean }) {
  return (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={`flex shrink-0 items-center gap-3 rounded-[9px] px-3 py-2 text-[13.5px] transition-colors ${
        on ? "bg-[#e8f0ff] font-semibold text-[#1f56d6]" : "text-[#3f444d] hover:bg-[#f3f4f6] hover:text-cx-text"
      }`}
    >
      <Icon name={icon} size={18} className="shrink-0" />
      <span className="truncate">{label}</span>
    </Link>
  );
}

/** A parent line in the sidebar with a down arrow (owner, 25 Dec 2026): it opens and closes its pages. The group holding
 *  the open page starts open; a person's choice stays until they leave the page. */
export function NavGroup({ label, icon, holds, children }: { label: string; icon: IconName; holds: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState<boolean | null>(null);
  const shown = open ?? holds;
  return (
    <div>
      <button type="button" onClick={() => setOpen(!shown)} aria-expanded={shown}
        className={`flex w-full items-center gap-3 rounded-[9px] px-3 py-2 text-left text-[13.5px] transition-colors hover:bg-[#f3f4f6] ${holds ? "font-semibold text-cx-text" : "text-[#3f444d]"}`}>
        <Icon name={icon} size={18} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <Icon name="chevron-down" size={14} className={`shrink-0 transition-transform duration-200 ${shown ? "rotate-180" : ""}`} />
      </button>
      {shown && <div className="mt-0.5 space-y-0.5 pl-[30px] [&_a>svg]:hidden">{children}</div>}
    </div>
  );
}
