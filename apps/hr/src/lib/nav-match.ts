import type { Menu, NavArea, NavPage } from "@/lib/nav";

export type Here = { area: NavArea; page: NavPage } | null;

/** The area and page an address belongs to: the longest address in the menu that covers it. Works on the server and in the browser. */
export function whereIs(menu: Menu, path: string): Here {
  let best: { area: NavArea; page: NavPage; len: number } | null = null;
  for (const area of [...menu.areas, ...menu.groups.flatMap((g) => g.areas)])
    for (const page of area.pages)
      for (const h of [page.href, ...(page.also ?? [])])
        if ((path === h || path.startsWith(h + "/")) && (!best || h.length > best.len)) best = { area, page, len: h.length };
  return best;
}
