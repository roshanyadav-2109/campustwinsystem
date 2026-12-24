import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { getFacets, getNewArrivals, readQuery, searchCatalogue } from "@/lib/data/opac";
import { libraryChild } from "@/lib/library-child";
import { Catalogue } from "@/components/library/student-library";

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
  return <Catalogue family={{ child, children }} f={f} facets={facets} list={list} fresh={fresh} searching={searching} />;
}
