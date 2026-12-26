"use client";
// Everything the search found, in the same groups and rows as the box at the top, across the page.
import { useState } from "react";
import { rank } from "@/lib/search/match";
import type { SearchGroup } from "@/lib/data/search";
import { NoMatch, SearchMenu, type MenuGroup } from "@/ui/search-menu";
import { entryTarget, hitRow, useGo, useSearchIndex } from "@/components/search-context";

const LABELS: Record<SearchGroup["key"], string> = { students: "Students", staff: "Staff", sections: "Classes", notices: "Notices" };

export function SearchResults({ q, groups }: { q: string; groups: SearchGroup[] }) {
  const { entries } = useSearchIndex();
  const go = useGo();
  const [active, setActive] = useState(-1);
  const found = q ? rank(q, entries) : [];
  const list: MenuGroup[] = [
    ...(["do", "go"] as const).map((kind) => ({
      key: kind, label: kind === "do" ? "Do" : "Go to",
      rows: found.filter((e) => e.kind === kind).map((e) => ({ id: e.id, title: e.title, hint: e.hint, icon: e.icon, tone: e.kind, onPick: () => go(entryTarget(e)) })),
    })),
    ...groups.map((g) => ({ key: g.key, label: LABELS[g.key], rows: g.hits.map((h, i) => hitRow(g.key, h, i, go)) })),
  ];
  return (
    <div className="sm-page">
      <SearchMenu id="ct-search-page" groups={list} query={q} active={active} setActive={setActive}
        empty={<NoMatch q={q} title={q ? undefined : "Type something in the search box at the top"} />} />
    </div>
  );
}
