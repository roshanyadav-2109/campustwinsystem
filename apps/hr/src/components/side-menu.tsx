"use client";
import { usePathname } from "next/navigation";
import type { Menu, NavArea } from "@/lib/nav";
import { whereIs } from "@/lib/nav-match";
import { NavLink, NavGroup } from "@/components/nav-link";
import { ChatNavLink } from "@/components/chat-nav";

// The side menu: one line for each area; My own, More and IT open and close.
export function SideMenu({ menu }: { menu: Menu }) {
  const here = whereIs(menu, usePathname())?.area;
  const line = (a: NavArea) => {
    const p = { href: a.pages[0].href, icon: a.icon, label: a.label, on: a === here };
    return p.href === "/chat" ? <ChatNavLink key={p.href} {...p} /> : <NavLink key={p.href} {...p} />;
  };
  return (
    <nav className="space-y-0.5" aria-label="Menu">
      {menu.areas.map(line)}
      {menu.groups.map((g) => <NavGroup key={g.label} label={g.label} icon={g.icon} holds={g.areas.some((a) => a === here)}>{g.areas.map(line)}</NavGroup>)}
    </nav>
  );
}
