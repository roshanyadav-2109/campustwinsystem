"use client";
import { usePathname, useSearchParams } from "next/navigation";
import type { Menu, NavArea } from "@/lib/nav";
import { keepChoice, whereIs } from "@/lib/nav-match";
import { NavLink, NavGroup } from "@/components/nav-link";

// The side menu: one line for each area; More and IT open and close.
export function SideMenu({ menu }: { menu: Menu }) {
  const path = usePathname();
  const query = useSearchParams();
  const here = whereIs(menu, path)?.area;
  const line = (a: NavArea) => <NavLink key={a.pages[0].href} href={keepChoice(path, a.pages[0].href, query)} icon={a.icon} label={a.label} on={a === here} />;
  return (
    <nav className="space-y-0.5" aria-label="Menu">
      {menu.areas.map(line)}
      {menu.groups.map((g) => <NavGroup key={g.label} label={g.label} icon={g.icon} holds={g.areas.some((a) => a === here)}>{g.areas.map(line)}</NavGroup>)}
    </nav>
  );
}
