// Library OPAC (members): the section tabs and the pages of a list. Server-safe (no state).
import { Btn, Tabs } from "@/ui/parts";
import { type OpacQuery } from "@/lib/data/opac";

const BASE = "/dashboard/library";

export type LibSection = "mine" | "search" | "eresources" | "desk";

/** The library's sections for a member. The library desk (reservation queue, e-resources, usage, public switch) is in Eternity Operations. */
export function LibTabs({ active, child }: { active: LibSection; child?: number | null }) {
  const c = child ? `?child=${child}` : "";
  const items = [
    { href: `${BASE}${c}`, label: "My books", key: "mine" },
    { href: `${BASE}/search${c}`, label: "Search the catalogue", key: "search" },
    { href: `${BASE}/eresources${c}`, label: "E-library", key: "eresources" },
  ];
  return <Tabs label="Library sections" items={items.map((i) => ({ href: i.href, label: i.label, active: i.key === active }))} />;
}

// a library that wrote "Shelf G" itself does not get "Shelf Shelf G"
const named = (word: string, v: string) => (v.trim().toLowerCase().startsWith(word.toLowerCase()) ? v.trim() : `${word} ${v}`);
export const where = (r: { branch?: string | null; shelf: string | null; rack: string | null }) =>
  [r.branch, r.shelf && named("Shelf", r.shelf), r.rack && named("Rack", r.rack)].filter(Boolean).join(", ");

/** Page address for a search, keeping the filters; `base` is the page itself. */
export function queryHref(base: string, f: Partial<OpacQuery>, extra: Record<string, string | number | null | undefined> = {}): string {
  const sp = new URLSearchParams();
  if (f.q) sp.set("q", f.q);
  if (f.type) sp.set("type", f.type);
  if (f.language) sp.set("lang", f.language);
  if (f.subject) sp.set("subject", f.subject);
  if (f.available) sp.set("avail", "1");
  if (f.sort && f.sort !== "title") sp.set("sort", f.sort);
  if (f.page) sp.set("page", String(f.page));
  for (const [k, v] of Object.entries(extra)) if (v !== null && v !== undefined && v !== "") sp.set(k, String(v));
  const qs = sp.toString();
  return qs ? `${base}?${qs}` : base;
}

export function Pager({ f, total, size, base, extra }: { f: OpacQuery; total: number; size: number; base: string; extra?: Record<string, string | number | null | undefined> }) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-between text-[14px]">
      <span className="ct-meta">Page {f.page + 1}/{pages}</span>
      <div className="flex gap-2">
        {f.page > 0 && <Btn size={28} href={queryHref(base, { ...f, page: f.page - 1 }, extra)}>Previous</Btn>}
        {f.page + 1 < pages && <Btn size={28} href={queryHref(base, { ...f, page: f.page + 1 }, extra)}>Next</Btn>}
      </div>
    </div>
  );
}
