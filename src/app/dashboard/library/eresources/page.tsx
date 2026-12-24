import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { getResources } from "@/lib/data/opac";
import { libraryChild } from "@/lib/library-child";
import { strParam } from "@/lib/utils";
import { ELibrary } from "@/components/library/student-library";

type SP = Promise<Record<string, string | string[] | undefined>>;
const BASE = "/dashboard/library/eresources";

// The e-library: e-books, e-journals, databases (N-LIST, DELNET, NDLI ...) and videos the library lists, as links.
// Each opens through /dashboard/library/open/<id>, which counts the opening for the usage report. Nothing is stored here.
export default async function ELibraryPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab(BASE);
  if (denied) return denied;
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  if (!session) return null;
  const { child, children } = await libraryChild(session, sp);
  const all = await getResources();
  const q = (strParam(sp.q) ?? "").trim().slice(0, 80).toLowerCase();
  const kind = strParam(sp.kind) ?? "";
  const subject = strParam(sp.subject) ?? "";
  const subjects = [...new Set(all.map((r) => r.subject).filter((s): s is string => !!s))].sort((a, b) => a.localeCompare(b));
  const shown = all.filter((r) => r.active
    && (!kind || r.kind === kind) && (!subject || r.subject === subject)
    && (!q || [r.title, r.subject, r.provider, r.description].some((s) => s?.toLowerCase().includes(q))));
  return <ELibrary family={{ child, children }} items={shown} any={all.some((r) => r.active)} subjects={subjects} q={q} kind={kind} subject={subject} />;
}
