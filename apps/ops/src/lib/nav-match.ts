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

// The hostel, mess, branch, store or gate chosen on one page stays chosen on the next page of the same kind.
const KEEP: [RegExp, string[]][] = [
  [/^\/hostel(\/|$)/, ["h", "b"]],
  [/^\/mess(\/|$)/, ["m"]],
  [/^\/library(\/|$)/, ["u"]],
  [/^\/inventory(\/(items|moves|count|consumption))?$/, ["u"]],
  [/^\/(front-desk|gate)(\/|$)/, ["u"]],
];
export function keepChoice(path: string, href: string, query: { get(k: string): string | null }): string {
  const k = KEEP.find(([re]) => re.test(path) && re.test(href));
  if (!k) return href;
  const q = new URLSearchParams();
  for (const name of k[1]) { const v = query.get(name); if (v) q.set(name, v); }
  return q.size ? `${href}?${q}` : href;
}
