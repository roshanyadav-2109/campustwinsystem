"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

// Row of page tabs (Settings, Console). Selected = underline and darker text.
export function Tabs({ items }: { items: { href: string; label: string; exact?: boolean }[] }) {
  const path = usePathname();
  return (
    <nav className="mb-4 flex gap-6 overflow-x-auto" aria-label="Sections">
      {items.map((t) => {
        const on = path === t.href || (!t.exact && path.startsWith(t.href + "/"));
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={on ? "page" : undefined}
            className={`shrink-0 border-b-2 pb-2 pt-1 text-[13.5px] transition-colors ${on ? "border-cx-blue font-semibold text-cx-text" : "border-transparent text-cx-text-2 hover:text-cx-text"}`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
