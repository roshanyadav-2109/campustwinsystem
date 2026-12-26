// The library as a student uses it, and a parent for a child: my books, the catalogue, one title and the e-library.
// Teachers who borrow use the same pages. The desk keeps views.tsx.
import Link from "@/components/ui/hover-link";
import { Choice, PageHead } from "@/ui/parts";
import { Icon, Sign } from "@/ui/kit";
import { FactBlocks, Facts, None, PanelButton, Records } from "@/components/student/record-list";
import { ACCESS_LABEL, KIND_LABEL, KIND_ORDER, OPAC_PAGE, OPAC_TYPE, type OpacBook, type OpacFacets, type OpacPage, type OpacQuery, type OpacType, type Resource } from "@/lib/data/opac";
import { LibTabs, Pager, where, type LibSection } from "./opac";
import { BookSearch } from "./book-search";
import { CancelReservation, ReserveButton } from "./reserve";
import { fmtDay, fmtMoney, plural, type Loan } from "./shared";

export type Family = { child: number | null; children: { id: number; full_name: string }[] };
const PAGE: Record<string, string> = { mine: "/dashboard/library", search: "/dashboard/library/search", eresources: "/dashboard/library/eresources" };
const warn = (words: React.ReactNode) => <span className="kc-word"><Icon name="warning-circle" size={18} />{words}</span>;

/** Title, the library's three pages and, for a parent of several, the child. */
export function LibraryPageHead({ active, family, children }: { active: LibSection; family: Family; children?: React.ReactNode }) {
  return (
    <>
      <PageHead title="Library">{children}</PageHead>
      <LibTabs active={active} child={family.child} />
      {family.children.length > 1 && <Choice label="Choose a child" items={family.children.map((c) => ({ href: `${PAGE[active]}?child=${c.id}`, label: c.full_name, active: c.id === family.child }))} />}
    </>
  );
}

export function MyLibrary({ current, history, limit }: { current: Loan[]; history: Loan[]; limit: number }) {
  const late = current.filter((l) => l.days_late > 0), unpaid = history.filter((l) => l.fine > 0 && !l.fine_paid);
  const due = [...current, ...unpaid].reduce((s, l) => s + l.fine, 0);
  const facts = (l: Loan): [string, React.ReactNode][] => [["Author", l.author], ["Accession number", l.accession_no], ["Issued", fmtDay(l.issued_on)]];
  return (
    <>
      <FactBlocks facts={[["Books with me", `${current.length}/${limit}`], ["Overdue", late.length > 0 && warn(late.length)], ["Fine to pay", due > 0 && fmtMoney(due)]]} />
      <div className="space-y-9">
        <Records label="Books with me" title="Books with me" none="You do not have any library books right now."
          columns={[{ label: "Book" }, { label: "Issued", width: "15%" }, { label: "Due", width: "15%" }, { label: "Status", width: "20%" }, { label: "Fine so far", width: "14%", align: "right" }]}
          rows={[...current].sort((a, b) => a.due_on.localeCompare(b.due_on)).map((l) => {
            const status = l.days_late > 0 ? warn(`Overdue by ${plural(l.days_late, "day", "days")}`) : "On time";
            return {
              id: l.id, name: l.title, cells: [l.title, fmtDay(l.issued_on), fmtDay(l.due_on), <span key="s">{status}</span>, l.fine > 0 ? fmtMoney(l.fine) : ""],
              body: <><Facts facts={[["Status", status], ["Due", fmtDay(l.due_on)], ["Fine so far", l.fine > 0 && fmtMoney(l.fine)], ...facts(l)]} />{l.days_late > 0 && <p className="text-[14px] text-ink-900">Return it to the library. The fine grows each day.</p>}</>,
            };
          })} />
        <Records label="Books I have returned" title="Books I have returned" none="Nothing returned yet." size={10}
          columns={[{ label: "Book" }, { label: "Issued", width: "15%" }, { label: "Returned", width: "15%" }, { label: "Fine", width: "34%" }]}
          rows={history.map((l) => {
            const fine = l.fine > 0 ? (l.fine_paid ? `${fmtMoney(l.fine)}, paid` : warn(`${fmtMoney(l.fine)} to pay`)) : "";
            return { id: l.id, name: l.title, cells: [l.title, fmtDay(l.issued_on), fmtDay(l.returned_on), fine && <span key="f">{fine}</span>], body: <Facts facts={[...facts(l), ["Returned", fmtDay(l.returned_on)], ["Fine", fine]]} /> };
          })} />
      </div>
    </>
  );
}

const inWords = (b: { copies: number; available: number }) => (b.copies <= 0 ? "No copies" : b.available <= 0 ? <span className="kc-word"><Sign kind="no" size={18} />All out</span> : <span className="kc-word"><Sign kind="ok" size={18} />{b.available}/{b.copies} in</span>);
const all = (label: string, values: string[], word: (v: string) => string = (v) => v) => [{ value: "", label }, ...values.map((v) => ({ value: v, label: word(v) }))];
const to = (id: number, child: number | null) => `/dashboard/library/book/${id}${child ? `?child=${child}` : ""}`;

export function Catalogue({ family, f, facets, list, fresh, searching }: {
  family: Family; f: OpacQuery; facets: OpacFacets; list: OpacPage; searching: boolean; fresh: { id: number; title: string; author: string; type: OpacType; added: string }[];
}) {
  const { child } = family;
  return (
    <div>
      <LibraryPageHead active="search" family={family}>
        {fresh.length > 0 && (
          <PanelButton label="New arrivals" kind="secondary">
            <ul className="space-y-2">
              {fresh.map((b) => (
                <li key={b.id}>
                  <Link prefetch={false} href={to(b.id, child)} className="block rounded-[8px] bg-panel px-4 py-3 text-[14px] text-ink-900 hover:bg-[#e9e9e9]">
                    <b className="block font-semibold">{b.title}</b>{[b.author, OPAC_TYPE[b.type] ?? b.type, `added ${fmtDay(b.added.slice(0, 10))}`].filter(Boolean).join(", ")}
                  </Link>
                </li>
              ))}
            </ul>
          </PanelButton>
        )}
      </LibraryPageHead>
      <BookSearch key={`${child}-${JSON.stringify(f)}`} action={PAGE.search} child={child} q={f.q} words="Title, author, subject, publisher or ISBN" available={f.available} choices={[
        ...(facets.types.length > 1 ? [{ name: "type", label: "Type", value: f.type, options: all("All types", facets.types, (t) => OPAC_TYPE[t as OpacType] ?? t) }] : []),
        ...(facets.languages.length > 1 ? [{ name: "lang", label: "Language", value: f.language, options: all("All languages", facets.languages) }] : []),
        ...(facets.subjects.length > 1 ? [{ name: "subject", label: "Subject", value: f.subject, options: all("All subjects", facets.subjects) }] : []),
        { name: "sort", label: "Order", value: f.sort, options: [{ value: "title", label: "Title A to Z" }, { value: "new", label: "Newest first" }, { value: "year", label: "Year of publication" }] },
      ]} />
      <Records art="no-results" label="Titles" title={searching ? `${plural(list.total, "title", "titles")} found` : `All ${plural(list.total, "title", "titles")}`} size={OPAC_PAGE}
        none={searching ? "No title matches that. Try fewer words, or clear a filter." : "The catalogue is empty. Titles show here once the library adds them."}
        columns={[{ label: "Title" }, { label: "Author", width: "20%" }, { label: "Subject", width: "16%", wide: true }, { label: "Type", width: "11%", wide: true }, { label: "Where", width: "17%" }, { label: "Copies", width: "13%" }]}
        rows={list.rows.map((r) => ({ id: r.id, name: r.title, href: to(r.id, child), cells: [r.title, r.author, r.subject || r.category, OPAC_TYPE[r.type] ?? r.type, where(r) || "Ask at the library", <span key="c">{inWords(r)}</span>] }))} />
      <Pager f={f} total={list.total} size={OPAC_PAGE} base={PAGE.search} extra={{ child }} />
    </div>
  );
}

const COPY: Record<string, string> = { available: "In the library", issued: "On loan", repair: "Being repaired" };

/** One title: whether it is in, what to do next, each copy, and its details beside them. */
export function OneBook({ book, back, parent, student }: { book: OpacBook; back: string; parent: boolean; student: number | null }) {
  const you = parent ? "the family" : "you";
  const next = book.with_me ? (parent ? "This book is already issued to your child." : "This book is already issued to you.")
    : book.mine?.status === "ready" ? `A copy is kept for ${parent ? "your child" : "you"} at the library for 3 days.`
    : book.mine ? `Reserved. ${parent ? "Your child is" : "You are"} number ${book.mine.position} in the queue, and ${you} will be told when a copy is back.`
    : !student ? (book.available > 0 ? "A copy is on the shelf. Collect it at the library desk." : "All copies are out. Reservations are for students and parents.")
    : book.available > 0 ? "A copy is on the shelf. Collect it at the library desk."
    : `All copies are out. Reserve it and ${you} will be told when one is back.`;
  const reserve = !!student && book.available <= 0 && !book.with_me && !book.mine;
  return (
    <div>
      <PageHead title={book.title} back={{ href: back, label: "Search the catalogue" }} />
      <FactBlocks facts={[["Copies", inWords(book)], ["Where", where(book) || "Ask at the library desk"], ["First due back", book.available <= 0 && book.expected_back && fmtDay(book.expected_back)], ["Waiting for it", book.waiting > 0 && plural(book.waiting, "person", "people")]]} />
      <div className="mb-8 flex flex-wrap items-center gap-x-5 gap-y-3 text-[14px] text-ink-900">
        <p>{next}</p>
        {reserve && <ReserveButton bookId={book.id} studentId={parent ? student : null} />}
        {book.mine && <CancelReservation holdId={book.mine.id} />}
      </div>
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(320px,440px)_minmax(0,1fr)]">
        <section>
          <h2 className="t-h2 mb-3 text-ink-900">About the book</h2>
          <Facts facts={[["Author", book.author], ["Type", OPAC_TYPE[book.type] ?? book.type], ["Publisher", book.publisher], ["Year", book.year], ["Subject", book.subject || book.category], ["Language", book.language], ["ISBN", book.isbn]]} />
          {book.summary && <p className="mt-4 text-[14px] leading-[22px] text-ink-900">{book.summary}</p>}
        </section>
        {book.copy_list.length > 0 && (
          <section>
            <h2 className="t-h2 mb-3 text-ink-900">Each copy</h2>
            <table className="w-full" aria-label="Each copy">
              <thead><tr><th scope="col">Copy</th><th scope="col">Status</th><th scope="col">Expected back</th></tr></thead>
              <tbody>{book.copy_list.map((c) => <tr key={c.no}><th scope="row">{c.no}</th><td>{COPY[c.status] ?? c.status}</td><td>{c.status === "issued" ? fmtDay(c.due_on) : ""}</td></tr>)}</tbody>
            </table>
          </section>
        )}
      </div>
    </div>
  );
}

export function NoBook({ back }: { back: string }) {
  return <div><PageHead title="Library" back={{ href: back, label: "Search the catalogue" }} /><None>That title is not in the catalogue.</None></div>;
}

/** The e-library. "Open" goes through /dashboard/library/open/<id>, which counts it for the usage report. */
export function ELibrary({ family, items, any, subjects, q, kind, subject }: { family: Family; items: Resource[]; any: boolean; subjects: string[]; q: string; kind: string; subject: string }) {
  const open = (r: Resource, size: 28 | 32) => <a href={`/dashboard/library/open/${r.id}`} target="_blank" rel="noopener noreferrer" className={`kc-btn ${size === 28 ? "kc-btn-subtle kc-btn-sm" : "kc-btn-primary kc-btn-md flex-1"}`}>Open</a>;
  return (
    <div>
      <LibraryPageHead active="eresources" family={family} />
      {any && <BookSearch key={`${family.child}-${q}-${kind}-${subject}`} action={PAGE.eresources} child={family.child} q={q} words="Title, subject or provider" choices={[
        { name: "kind", label: "Kind", value: kind, options: all("All kinds", KIND_ORDER, (k) => KIND_LABEL[k]) },
        ...(subjects.length > 0 ? [{ name: "subject", label: "Subject", value: subject, options: all("All subjects", subjects) }] : []),
      ]} />}
      <Records art="no-results" label="E-library" none={any ? "Nothing matches that. Try fewer words, or clear a filter." : "No e-resources yet. The library lists e-books, journals and databases here."}
        columns={[{ label: "Kind", width: "13%", wide: true }, { label: "Title" }, { label: "Provider", width: "17%" }, { label: "Subject", width: "15%", wide: true }, { label: "How to get in", width: "20%" }, { label: "Link", width: "9%", wide: true }]}
        rows={KIND_ORDER.flatMap((k) => items.filter((r) => r.kind === k)).map((r) => ({
          id: r.id, name: r.title, group: r.kind, cells: [KIND_LABEL[r.kind] ?? r.kind, r.title, r.provider ?? "", r.subject ?? "", ACCESS_LABEL[r.access] ?? r.access, <span key="o">{open(r, 28)}</span>],
          body: <><Facts facts={[["Kind", KIND_LABEL[r.kind] ?? r.kind], ["Provider", r.provider], ["Subject", r.subject], ["How to get in", ACCESS_LABEL[r.access] ?? r.access], ["Note", r.note]]} />{r.description && <p className="text-[14px] leading-[22px] text-ink-900">{r.description}</p>}</>,
          foot: <div className="flex gap-2">{open(r, 32)}{r.fileUrl && <a href={r.fileUrl} target="_blank" rel="noopener noreferrer" className="kc-btn kc-btn-subtle kc-btn-md flex-1">Open the file</a>}</div>,
        }))} />
    </div>
  );
}
