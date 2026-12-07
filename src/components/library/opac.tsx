// Library OPAC (members): the section tabs, the search form and the result list. Server-safe (no state).
import Link from "@/components/ui/hover-link";
import { Btn, Chip, Input, Select, Tabs } from "@/ui/parts";
import { OPAC_TYPE, type OpacFacets, type OpacQuery, type OpacRow } from "@/lib/data/opac";

const BASE = "/dashboard/library";

export type LibSection = "mine" | "search" | "eresources" | "desk";

/** The library's sections for a member; the desk tab is for those who run the library (and the head, who reads usage). */
export function LibTabs({ active, desk, child }: { active: LibSection; desk?: boolean; child?: number | null }) {
  const c = child ? `?child=${child}` : "";
  const items = [
    { href: `${BASE}${c}`, label: "My books", key: "mine" },
    { href: `${BASE}/search${c}`, label: "Search the catalogue", key: "search" },
    { href: `${BASE}/eresources${c}`, label: "E-library", key: "eresources" },
    ...(desk ? [{ href: `${BASE}/desk`, label: "Library desk", key: "desk" }] : []),
  ];
  return <Tabs label="Library sections" items={items.map((i) => ({ href: i.href, label: i.label, active: i.key === active }))} />;
}

export const where = (r: { branch?: string | null; shelf: string | null; rack: string | null }) =>
  [r.branch, r.shelf ? `Shelf ${r.shelf}` : null, r.rack ? `Rack ${r.rack}` : null].filter(Boolean).join(", ");

export function Availability({ copies, available }: { copies: number; available: number }) {
  if (copies <= 0) return <Chip>No copies</Chip>;
  if (available <= 0) return <Chip tone="bad">All out</Chip>;
  return <Chip tone="ok">{available} of {copies} in</Chip>;
}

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

/** The search box and filters as a plain form (GET), so a search is a link that can be shared. */
export function SearchForm({ action, f, facets, child }: { action: string; f: OpacQuery; facets: OpacFacets; child?: number | null }) {
  return (
    <form action={action} method="get" className="flex flex-wrap items-end gap-3">
      {child ? <input type="hidden" name="child" value={child} /> : null}
      <div className="min-w-[240px] flex-1">
        <Input name="q" defaultValue={f.q} maxLength={120} aria-label="Search the catalogue" placeholder="Title, author, subject, publisher or ISBN" />
      </div>
      {facets.types.length > 1 && (
        <Select name="type" defaultValue={f.type} aria-label="Type" className="w-40">
          <option value="">All types</option>
          {facets.types.map((t) => <option key={t} value={t}>{OPAC_TYPE[t as keyof typeof OPAC_TYPE] ?? t}</option>)}
        </Select>
      )}
      {facets.languages.length > 1 && (
        <Select name="lang" defaultValue={f.language} aria-label="Language" className="w-40">
          <option value="">All languages</option>
          {facets.languages.map((l) => <option key={l} value={l}>{l}</option>)}
        </Select>
      )}
      {facets.subjects.length > 1 && (
        <Select name="subject" defaultValue={f.subject} aria-label="Subject" className="w-48">
          <option value="">All subjects</option>
          {facets.subjects.map((s) => <option key={s} value={s}>{s}</option>)}
        </Select>
      )}
      <Select name="sort" defaultValue={f.sort} aria-label="Order" className="w-40">
        <option value="title">Title A to Z</option>
        <option value="new">Newest first</option>
        <option value="year">Year of publication</option>
      </Select>
      <label className="flex h-8 items-center gap-2 text-[14px] text-[var(--ct-text)]">
        <input type="checkbox" name="avail" value="1" defaultChecked={f.available} /> Available now
      </label>
      <Btn type="submit" kind="primary">Search</Btn>
    </form>
  );
}

export function ResultsTable({ rows, href }: { rows: OpacRow[]; href: (id: number) => string }) {
  return (
    <table className="ct-table">
      <thead><tr><th>Title</th><th>Type</th><th>Where</th><th className="text-right">Copies</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td>
              <Link prefetch={false} href={href(r.id)} className="ct-row-name ct-row-hit">{r.title}</Link>
              <div className="ct-meta">{[r.author, r.publisher, r.year].filter(Boolean).join(", ")}</div>
            </td>
            <td>{OPAC_TYPE[r.type] ?? r.type}{r.subject || r.category ? <div className="ct-meta">{r.subject || r.category}</div> : null}</td>
            <td>{where(r) || <span className="ct-meta">Ask at the library</span>}</td>
            <td className="text-right"><Availability copies={r.copies} available={r.available} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Pager({ f, total, size, base, extra }: { f: OpacQuery; total: number; size: number; base: string; extra?: Record<string, string | number | null | undefined> }) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-between text-[14px]">
      <span className="ct-meta">Page {f.page + 1} of {pages}</span>
      <div className="flex gap-2">
        {f.page > 0 && <Btn size={28} href={queryHref(base, { ...f, page: f.page - 1 }, extra)}>Previous</Btn>}
        {f.page + 1 < pages && <Btn size={28} href={queryHref(base, { ...f, page: f.page + 1 }, extra)}>Next</Btn>}
      </div>
    </div>
  );
}
