import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { getFacets, getNewArrivals, OPAC_PAGE, OPAC_TYPE, readQuery, searchCatalogue } from "@/lib/data/opac";
import { libraryChild } from "@/lib/library-child";
import { fmtDay } from "@/components/library/shared";
import { Card, Choice, Empty, PageHead } from "@/ui/parts";
import Link from "@/components/ui/hover-link";
import { Catalogue } from "@/components/library/student-library";
import { LibTabs, Pager, ResultsTable, SearchForm } from "@/components/library/opac";

type SP = Promise<Record<string, string | string[] | undefined>>;
const BASE = "/dashboard/library/search";

// Library catalogue (OPAC) for members: students, parents (for their child) and staff. Search by title, author, subject,
// publisher or ISBN; filter by type, language, subject and "available now"; the item page shows the copies and the shelf.
export default async function LibrarySearchPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab(BASE);
  if (denied) return denied;
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  if (!session) return null;
  const f = readQuery(sp);
  const { child, children } = await libraryChild(session, sp);
  const searching = !!(f.q || f.type || f.language || f.subject || f.available);
  const [facets, list, fresh] = await Promise.all([
    getFacets(),
    searchCatalogue(f),
    searching ? Promise.resolve([]) : getNewArrivals(8),
  ]);
  if (session.role === "student" || session.role === "guardian") return <Catalogue family={{ child, children }} f={f} facets={facets} list={list} fresh={fresh} searching={searching} />;
  const bookHref = (id: number) => `/dashboard/library/book/${id}${child ? `?child=${child}` : ""}`;
  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
      <PageHead title="Library" />
      <LibTabs active="search" child={child} />
      {session.role === "guardian" && children.length > 1 && (
        <Choice label="Choose a child" items={children.map((c) => ({ href: `${BASE}?child=${c.id}`, label: c.full_name, active: c.id === child }))} />
      )}
      <Card>
        <SearchForm action={BASE} f={f} facets={facets} child={child} />
      </Card>
      {!searching && fresh.length > 0 && (
        <Card title="New arrivals">
          <ul className="grid gap-x-8 gap-y-2 sm:grid-cols-2">
            {fresh.map((b) => (
              <li key={b.id} className="min-w-0">
                <Link prefetch={false} href={bookHref(b.id)} className="ct-row-name ct-row-hit">{b.title}</Link>
                <div className="ct-meta">{[b.author, OPAC_TYPE[b.type] ?? b.type, `added ${fmtDay(b.added.slice(0, 10))}`].filter(Boolean).join(", ")}</div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card title={searching ? `${list.total} ${list.total === 1 ? "title" : "titles"} found` : "All titles"} meta={searching ? undefined : `${list.total} in the catalogue`}>
        {list.rows.length === 0 ? (
          <Empty icon="library" title={searching ? "No title matches that" : "The catalogue is empty"} line={searching ? "Try fewer words, or clear a filter." : "Titles show here once the library adds them."} />
        ) : (
          <>
            <ResultsTable rows={list.rows} href={bookHref} />
            <Pager f={f} total={list.total} size={OPAC_PAGE} base={BASE} extra={{ child }} />
          </>
        )}
      </Card>
    </div>
  );
}
