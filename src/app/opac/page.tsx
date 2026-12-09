import type { Metadata } from "next";
import Link from "next/link";
import { SchoolEmblem } from "@/components/brand";
import { getBrand } from "@/lib/brand-server";
import { Input, Select } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { OPAC_TYPE, PUBLIC_PAGE, getPublicInfo, readQuery, searchPublic, type OpacPage } from "@/lib/data/opac";
import { queryHref } from "@/components/library/opac";

// Public library catalogue (0847): no sign-in, read-only. It shows the catalogue and whether a copy is in, never who has a book.
// It works only when the library has switched it on. The server reads through functions only it may call, 20 titles a page
// and at most 100 pages, and keeps an answer for a short time, so repeated searches do not reach the database.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const brand = await getBrand();
  return { title: `Library catalogue | ${brand.shortName}`, description: `Search the library catalogue of ${brand.fullName}.` };
}

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function PublicCataloguePage({ searchParams }: { searchParams: SP }) {
  const [brand, sp] = await Promise.all([getBrand(), searchParams]);
  if (brand.slug && (brand.status === "closed" || brand.status === "archived")) {
    const { Closed } = await import("@/components/closed");
    return <Closed name={brand.name} archived={brand.status === "archived"} />;
  }
  const info = brand.schoolId ? await getPublicInfo(brand.schoolId) : { enabled: false };
  const f = readQuery(sp);
  let list: OpacPage = { total: 0, rows: [] };
  let failed = false;
  if (brand.schoolId && info.enabled) {
    try { list = await searchPublic(brand.schoolId, f); } catch { failed = true; }
  }
  const facets = info.enabled ? info.facets : undefined;
  const pages = Math.max(1, Math.min(100, Math.ceil(list.total / PUBLIC_PAGE)));
  const searching = !!(f.q || f.type || f.language || f.subject || f.available);
  return (
    <div className="min-h-dvh bg-paper">
      <header className="border-b border-hair">
        <div className="mx-auto flex w-full max-w-4xl items-center gap-3 px-5 py-4 sm:px-8">
          <SchoolEmblem size={48} logo={brand.logo} monogram={brand.monogram} name={brand.name} />
          <div className="leading-tight">
            <div className="text-[16px] font-semibold text-ink-900">{brand.name}</div>
            {brand.place && <div className="text-[13px] text-ink-500">{brand.place}</div>}
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-4xl px-5 py-8 sm:px-8">
        <h1 className="t-h1 text-ink-900">Library catalogue</h1>
        {!info.enabled ? (
          <p className="mt-3 text-[14px] text-ink-500">The library catalogue is not open to the public. Members can search it after signing in.</p>
        ) : (
          <>
            {info.intro && <p className="mt-1 text-[14px] text-ink-500">{info.intro}</p>}
            <form action="/opac" method="get" className="mt-5 flex flex-wrap items-end gap-3">
              <div className="min-w-[240px] flex-1">
                <Input name="q" defaultValue={f.q} maxLength={120} aria-label="Search the catalogue" placeholder="Title, author, subject, publisher or ISBN" />
              </div>
              {facets && facets.types.length > 1 && (
                <Select name="type" defaultValue={f.type} aria-label="Type" className="w-40">
                  <option value="">All types</option>
                  {facets.types.map((t) => <option key={t} value={t}>{OPAC_TYPE[t as keyof typeof OPAC_TYPE] ?? t}</option>)}
                </Select>
              )}
              {facets && facets.languages.length > 1 && (
                <Select name="lang" defaultValue={f.language} aria-label="Language" className="w-40">
                  <option value="">All languages</option>
                  {facets.languages.map((l) => <option key={l} value={l}>{l}</option>)}
                </Select>
              )}
              {facets && facets.subjects.length > 1 && (
                <Select name="subject" defaultValue={f.subject} aria-label="Subject" className="w-48">
                  <option value="">All subjects</option>
                  {facets.subjects.map((s) => <option key={s} value={s}>{s}</option>)}
                </Select>
              )}
              <label className="flex h-8 items-center gap-2 text-[14px] text-ink-900"><input type="checkbox" name="avail" value="1" defaultChecked={f.available} /> Available now</label>
              <Button type="submit">Search</Button>
            </form>
            {failed ? (
              <p className="mt-6 text-[14px] text-ink-500">The catalogue could not be read just now. Please try again in a moment.</p>
            ) : list.rows.length === 0 ? (
              <p className="mt-6 text-[14px] text-ink-500">{searching ? "No title matches that. Try fewer words, or clear a filter." : "The catalogue is empty."}</p>
            ) : (
              <>
                <p className="mt-5 text-[13px] text-ink-500">{list.total} {list.total === 1 ? "title" : "titles"}{searching ? " found" : ""}</p>
                <ul className="mt-2 divide-y divide-hair border-y border-hair">
                  {list.rows.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 py-3">
                      <div className="min-w-0 flex-1">
                        <Link href={`/opac/${r.id}`} className="text-[15px] font-medium text-[#2a5ee0] hover:underline">{r.title}</Link>
                        <div className="text-[13px] text-ink-500">{[r.author, r.publisher, r.year].filter(Boolean).join(", ")}</div>
                        <div className="text-[13px] text-ink-500">{[OPAC_TYPE[r.type] ?? r.type, r.subject || r.category, r.branch, r.shelf ? `Shelf ${r.shelf}` : null, r.rack ? `Rack ${r.rack}` : null].filter(Boolean).join(", ")}</div>
                      </div>
                      <span className={`text-[13px] font-medium ${r.copies > 0 && r.available > 0 ? "text-up" : "text-ink-500"}`}>
                        {r.copies <= 0 ? "No copies" : r.available > 0 ? `${r.available} of ${r.copies} in` : "All copies out"}
                      </span>
                    </li>
                  ))}
                </ul>
                {pages > 1 && (
                  <div className="mt-4 flex items-center justify-between text-[14px]">
                    <span className="text-ink-500">Page {Math.min(f.page, 100) + 1} of {pages}</span>
                    <span className="flex gap-3">
                      {f.page > 0 && <Link href={queryHref("/opac", { ...f, page: f.page - 1 })} className="text-[#2a5ee0] hover:underline">Previous</Link>}
                      {f.page + 1 < pages && <Link href={queryHref("/opac", { ...f, page: f.page + 1 })} className="text-[#2a5ee0] hover:underline">Next</Link>}
                    </span>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
