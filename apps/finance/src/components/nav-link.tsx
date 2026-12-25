"use client";
import Link from "next/link";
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
