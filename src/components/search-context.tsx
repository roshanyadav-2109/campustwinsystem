"use client";
// What this person can find (their pages and jobs), built once by the shell and read by the top box and the results page.
import { createContext, useCallback, useContext } from "react";
import { usePathname } from "next/navigation";
import { useNavigate } from "@/components/nav-progress";
import type { SearchEntry } from "@/lib/search/catalogue";
import type { SearchGroup, SearchHit } from "@/lib/data/search";
import type { MenuRow, MenuTone } from "@/ui/search-menu";
import type { NavRole } from "@/lib/nav";

export type SearchIndex = { entries: SearchEntry[]; role: NavRole; /** adds ?child= for a parent */ href: (h: string) => string };
export const SearchContext = createContext<SearchIndex>({ entries: [], role: "student", href: (h) => h });
export const useSearchIndex = () => useContext(SearchContext);

export type Target = { id: string; title: string; hint: string; href: string; icon: MenuRow["icon"]; tone: MenuTone; newTab?: boolean };

export const entryTarget = (e: SearchEntry): Target => ({ id: e.id, title: e.title, hint: e.hint, href: e.href, icon: e.icon, tone: e.kind, newTab: e.newTab });

const RECORD: Record<SearchGroup["key"], { icon: MenuRow["icon"]; tone: MenuTone }> = {
  students: { icon: "student", tone: "student" }, staff: { icon: "identification-card", tone: "staff" },
  sections: { icon: "chalkboard", tone: "class" }, notices: { icon: "bell", tone: "notice" },
};
export const hitRow = (key: SearchGroup["key"], h: SearchHit, i: number, open: (t: Target) => void): MenuRow => {
  const id = `${key}-${i}`;
  return { id, title: h.title, hint: h.detail, face: h.face, ...RECORD[key], disabled: !h.href,
    onPick: h.href ? () => open({ id: `r:${h.href}:${h.title}`, title: h.title, hint: h.detail ?? "", href: h.href!, ...RECORD[key] }) : undefined };
};

/** Opens what was picked: another site as it is, a link to the page already open afresh (so its form opens). */
export function useGo() {
  const navigate = useNavigate();
  const pathname = usePathname();
  const { href } = useSearchIndex();
  return useCallback((t: { href: string; newTab?: boolean }) => {
    if (t.newTab) { window.open(t.href, "_blank", "noopener"); return; }
    if (t.href.startsWith("https:") || t.href.startsWith("/pin") || t.href.startsWith("/devices")) { window.location.assign(t.href); return; }
    const to = href(t.href);
    if (/[?#]/.test(to) && to.split(/[?#]/)[0] === pathname) window.location.assign(to);
    else navigate(to);
  }, [navigate, pathname, href]);
}
