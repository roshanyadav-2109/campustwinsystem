"use client";
// Everything the search found, in one table: the name leads to the page.
import Link from "@/components/ui/hover-link";
import { Records } from "@/components/student/records";
import type { SearchGroup, SearchHit } from "@/lib/data/search";

type Row = SearchHit & { key: string; kind: string; label: string };

export function SearchResults({ groups }: { groups: SearchGroup[] }) {
  const rows: Row[] = groups.flatMap((g) => g.hits.map((h, i) => ({ ...h, key: `${g.key}${i}`, kind: g.key, label: g.label })));
  return (
    <Records title="Search results" rows={rows} rowKey={(r) => r.key} name={(r) => r.title} none="" page={40}
      filters={groups.length > 1 ? [{ key: "kind", label: "Show", all: "Everything", options: groups.map((g) => ({ value: g.key, label: g.label })), test: (r, v) => r.kind === v }] : []}
      cols={[
        { head: "Found", cell: (r) => (r.href ? <Link prefetch={false} href={r.href} className="underline underline-offset-[3px]">{r.title}</Link> : r.title), lead: true },
        { head: "Details", cell: (r) => r.detail, width: "38%" },
        { head: "Kind", cell: (r) => r.label, width: "18%" },
      ]} />
  );
}
