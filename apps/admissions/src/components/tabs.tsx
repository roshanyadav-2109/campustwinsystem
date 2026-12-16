"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

// Row of page tabs (Settings, Console). Selected = underline and darker text.
export function Tabs({ items }: { items: { href: string; label: string; exact?: boolean }[] }) {
  const path = usePathname();
  return (
    <nav className="mb-4 flex gap-1 overflow-x-auto border-b border-cx-line" aria-label="Sections">
      {items.map((t) => {
        const on = path === t.href || (!t.exact && path.startsWith(t.href + "/"));
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={on ? "page" : undefined}
            className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-[13.5px] transition-colors ${on ? "border-cx-text font-medium text-cx-text" : "border-transparent text-cx-text-2 hover:text-cx-text"}`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
