import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { ACCESS_LABEL, KIND_LABEL, KIND_ORDER, getResources, type Resource } from "@/lib/data/opac";
import { libraryChild } from "@/lib/library-child";
import { strParam } from "@/lib/utils";
import { Btn, Card, Chip, Empty, Input, PageHead, Select } from "@/ui/parts";
import { ELibrary } from "@/components/library/student-library";
import { LibTabs } from "@/components/library/opac";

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
  if (session.role === "student" || session.role === "guardian") return <ELibrary family={{ child, children }} items={shown} any={all.some((r) => r.active)} subjects={subjects} q={q} kind={kind} subject={subject} />;
  const groups = KIND_ORDER.map((k) => ({ k, items: shown.filter((r) => r.kind === k) })).filter((g) => g.items.length);
  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
      <PageHead title="Library" />
      <LibTabs active="eresources" child={child} />
      <Card>
        <form action={BASE} method="get" className="flex flex-wrap items-end gap-3">
          {child ? <input type="hidden" name="child" value={child} /> : null}
          <div className="min-w-[240px] flex-1"><Input name="q" defaultValue={q} maxLength={80} aria-label="Search e-resources" placeholder="Title, subject or provider" /></div>
          <Select name="kind" defaultValue={kind} aria-label="Kind" className="w-44">
            <option value="">All kinds</option>
            {KIND_ORDER.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </Select>
          {subjects.length > 0 && (
            <Select name="subject" defaultValue={subject} aria-label="Subject" className="w-48">
              <option value="">All subjects</option>
              {subjects.map((s) => <option key={s} value={s}>{s}</option>)}
            </Select>
          )}
          <Btn type="submit" kind="primary">Search</Btn>
        </form>
      </Card>
      {groups.length === 0 ? (
        <Card><Empty icon="library" title={all.length ? "Nothing matches that" : "No e-resources yet"} line={all.length ? "Try fewer words, or clear a filter." : "The library lists e-books, journals and databases here."} /></Card>
      ) : groups.map((g) => (
        <Card key={g.k} title={KIND_LABEL[g.k]}>
          <ul className="flex flex-col divide-y divide-[var(--ct-line)]">
            {g.items.map((r) => <ResourceRow key={r.id} r={r} />)}
          </ul>
        </Card>
      ))}
    </div>
  );
}

function ResourceRow({ r }: { r: Resource }) {
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1">
        <a href={`/dashboard/library/open/${r.id}`} target="_blank" rel="noopener noreferrer" className="ct-row-name ct-row-hit">{r.title}</a>
        <div className="ct-meta">{[r.provider, r.subject].filter(Boolean).join(", ")}</div>
        {r.description && <p className="mt-1 text-[14px] text-[var(--ct-text)]">{r.description}</p>}
        {r.note && <p className="ct-meta mt-1">{r.note}</p>}
      </div>
      <div className="flex items-center gap-2">
        <Chip tone={r.access === "open" ? "ok" : "neutral"}>{ACCESS_LABEL[r.access] ?? r.access}</Chip>
        {r.fileUrl && <a href={r.fileUrl} target="_blank" rel="noopener noreferrer" className="text-[13px] text-[var(--ct-link,#2a5ee0)] hover:underline">Open the file</a>}
      </div>
    </li>
  );
}
