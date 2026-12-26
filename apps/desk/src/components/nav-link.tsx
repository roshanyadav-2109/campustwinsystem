"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/components/icons";

export type MenuItem = { href: string; icon: IconName; label: string; exact?: boolean; also?: string[] };

const under = (path: string, h: string) => path === h || path.startsWith(h + "/");
export function pickMenuItem(path: string, items: MenuItem[]): string | null {
  // the longest matching address wins, so "File posts" (/files/settings) belongs to Settings and not to Files
  if (under(path, "/files/settings") || (under(path, "/it") && !items.some((i) => i.href === "/it"))) return "/settings";
  let best: { href: string; n: number } | null = null;
  for (const i of items) for (const h of [i.href, ...(i.also ?? [])]) {
    if ((i.exact && h === i.href ? path === h : under(path, h)) && (!best || h.length > best.n)) best = { href: i.href, n: h.length };
  }
  return best?.href ?? null;
}

// The side menu. The selected line is violet on a light violet fill (Desk's own colour, as HR is blue and Finance green).
export function SideNav({ items }: { items: MenuItem[] }) {
  const path = usePathname();
  const at = pickMenuItem(path, items);
  return (
    <nav aria-label="Main" className="space-y-0.5">
      {items.map((i) => {
        const on = i.href === at;
        return (
          <Link key={i.href} href={i.href} aria-current={on ? "page" : undefined}
            className={`flex items-center gap-3 rounded-[9px] px-3 py-2 text-[13.5px] transition-colors ${on ? "bg-cx-desk-soft font-semibold text-cx-desk" : "text-[#3f444d] hover:bg-[#f3f4f6] hover:text-cx-text"}`}>
            <Icon name={i.icon} size={18} className="shrink-0" />
            <span className="truncate">{i.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

// Phones and small tablets: the first lines of the same menu as tabs at the bottom; when there are more than five, the last tab
// opens the rest. Same words as on a computer.
export function MobileNav({ items }: { items: MenuItem[] }) {
  const path = usePathname();
  const at = pickMenuItem(path, items);
  const few = items.length <= 5;
  const tabs = few ? items : items.slice(0, 4);
  const rest = few ? [] : items.slice(4);
  const tab = "flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[11.5px]";
  const inRest = rest.some((i) => i.href === at);
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 flex border-t border-cx-line bg-white pb-[env(safe-area-inset-bottom)] print:hidden lg:hidden">
      {tabs.map((i) => (
        <Link key={i.href} href={i.href} aria-current={i.href === at ? "page" : undefined} className={`${tab} ${i.href === at ? "font-medium text-cx-desk" : "text-cx-muted"}`}>
          <Icon name={i.icon} size={20} /><span className="max-w-full truncate px-1">{i.label}</span>
        </Link>
      ))}
      {rest.length > 0 && (
        // closed again after every navigation: the key changes with the page
        <details key={path} className="group flex min-w-0 flex-1">
          <summary className={`${tab} h-full cursor-pointer list-none [&::-webkit-details-marker]:hidden ${inRest ? "font-medium text-cx-desk" : "text-cx-muted"}`}>
            <Icon name="overview" size={20} /><span>More</span>
          </summary>
          <ul className="absolute inset-x-0 bottom-full rounded-t-[14px] border-t border-cx-line bg-white px-3 py-3 shadow-[0_-8px_24px_rgba(0,0,0,0.12)]">
            {rest.map((i) => (
              <li key={i.href}>
                <Link href={i.href} aria-current={i.href === at ? "page" : undefined}
                  className={`flex min-h-11 items-center gap-3 rounded-[9px] px-3 text-[14.5px] ${i.href === at ? "bg-cx-desk-soft font-semibold text-cx-desk" : "text-cx-text-2 hover:bg-[#f3f4f6]"}`}>
                  <Icon name={i.icon} size={20} className="shrink-0" />{i.label}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </nav>
  );
}
