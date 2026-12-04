"use client";
import Link from "@/components/ui/hover-link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

// The side list inside Settings: one entry per section this person may open.
export function SettingsNav({ title, items }: { title: string; items: { href: string; label: string; group?: string }[] }) {
  const pathname = usePathname();
  // sections under plain headings (Institution, Academics, Money, People and access, Integrations), in that order
  const groups: { name: string; items: typeof items }[] = [];
  for (const i of items) {
    const g = i.group ?? "";
    const at = groups.find((x) => x.name === g);
    if (at) at.items.push(i); else groups.push({ name: g, items: [i] });
  }
  return (
    <nav aria-label={title} className="min-w-0 lg:sticky lg:top-4">
      <div className="mb-2 px-3 text-[13px] font-semibold uppercase tracking-wide text-muted">{title}</div>
      <div className="flex gap-1 overflow-x-auto lg:flex-col lg:gap-3 lg:overflow-visible">
      {groups.map((g) => (
      <div key={g.name} className="flex shrink-0 gap-1 lg:flex-col">
      {g.name && <div className="hidden px-3 pt-1 text-[12px] font-medium text-ink-500 lg:block">{g.name}</div>}
      <ul className="flex gap-1 lg:flex-col">
        {g.items.map((i) => {
          const on = pathname === i.href || pathname.startsWith(`${i.href}/`);
          return (
            <li key={i.href} className="shrink-0">
              <Link href={i.href} aria-current={on ? "page" : undefined}
                className={cn("block rounded-sm px-3 py-2 text-[14px] transition-colors",
                  on ? "bg-[#f4f5f5] font-semibold text-[#2a5ee0]" : "text-ink-700 hover:bg-panel hover:text-ink-900")}>
                {i.label}
              </Link>
            </li>
          );
        })}
      </ul>
      </div>
      ))}
      </div>
    </nav>
  );
}
