/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { libScope, LIB_TABS, COPY_STATUS } from "@/lib/library/data";
import { UnitSwitch, SectionTabs } from "@/lib/library/ui";
import { ActBtn } from "@/lib/library/buttons";
import { PageHeader, Section, Empty, Table, td, inputCls, inputBase, labelCls, btnPrimary, btnGhost, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveBook, setBookActive, addCopy, setCopyStatus, moveBook, moveCopy, saveLink, deleteLink } from "../actions";
import { BookImport } from "./book-import";
import { DetailsForm } from "@/components/import/details-form";

export const metadata = { title: "Catalogue" };

type Book = { id: number; accession_no: string; title: string; author: string; publisher: string | null; isbn: string | null; category: string; language: string | null;
  shelf: string | null; copies_total: number; is_active: boolean; copies_out: number; copies_free: number; copies_tagged: number; branch_id: number; total: number };

function BookFields({ b }: { b?: Book }) {
  const f = (n: string, l: string, v: string | number | null | undefined, req = false, w = "") => (
    <div className={w}><label className={labelCls} htmlFor={`${n}-${b?.id ?? "new"}`}>{l}</label>
      <input id={`${n}-${b?.id ?? "new"}`} name={n} defaultValue={v ?? ""} required={req} className={inputCls} /></div>
  );
  return (
    <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]">
      {f("accession", "Accession number", b?.accession_no, true)}{f("title", "Title", b?.title, true, "sm:col-span-2")}{f("author", "Author", b?.author, true)}
      {f("category", "Category", b?.category)}{f("publisher", "Publisher", b?.publisher)}{f("isbn", "ISBN", b?.isbn)}{f("language", "Language", b?.language)}
      {f("shelf", "Shelf", b?.shelf)}{f("copies", "Copies", b?.copies_total ?? 1, true)}
    </div>
  );
}

export default async function Catalogue({ searchParams }: { searchParams: Promise<{ u?: string; q?: string; p?: string; book?: string; all?: string }> }) {
  const sp = await searchParams;
  const s = await libScope(sp);
  if (!s.branch) return (<><PageHeader title="Catalogue" /><Section><Empty>No branch yet. Ask the office to add you under Units.</Empty></Section></>);
  const page = Math.max(0, Number(sp.p) || 0);
  const q = (sp.q ?? "").slice(0, 60);
  const { data } = await s.ldb.rpc("ops_lib_books", { p_branch: s.branch.id, p_q: q || null, p_offset: page * 50, p_inactive: sp.all === "1" });
  const books = (data ?? []) as Book[];
  const total = Number(books[0]?.total ?? 0);
  const bookId = Number(sp.book) || null;
  let open: Book | null = null; let copies: any[] = []; let links: any[] = []; let kept: any[] = [];
  if (bookId) {
    const [cp, lk] = await Promise.all([
      s.ldb.schema("ops").from("library_copy").select("id, copy_no, barcode, rfid_tag, status, note").eq("book_id", bookId).order("copy_no"),
      s.ldb.schema("ops").from("library_book_link").select("id, kind, label, url").eq("book_id", bookId).order("id"),
    ]);
    links = lk.data ?? [];
    open = books.find((b) => b.id === bookId) ?? null;
    if (!open) {
      const { data: b } = await s.ldb.schema("ops").from("library_book").select("id, accession_no, title, author, publisher, isbn, category, language, shelf, copies_total, is_active, library_branch_id").eq("id", bookId).maybeSingle();
      if (b) open = { ...b, branch_id: b.library_branch_id, copies_out: 0, copies_free: 0, copies_tagged: 0, total: 0 } as Book;
    }
    copies = cp.data ?? [];
    const ids = copies.map((c) => c.id).join(",");
    const { data: d } = await s.ldb.schema("ops").from("kept_detail").select("id, heading, value, book_id, copy_id")
      .or(ids ? `book_id.eq.${bookId},copy_id.in.(${ids})` : `book_id.eq.${bookId}`).order("id");
    kept = d ?? [];
  }
  const base = `/library/catalogue${s.qs}${q ? `&q=${encodeURIComponent(q)}` : ""}${sp.all === "1" ? "&all=1" : ""}`;
  const others = s.branches.filter((b) => b.id !== s.branch!.id);
  return (
    <>
      <PageHeader title="Catalogue" sub="Copies out and free, by title." />
      <UnitSwitch units={s.branches} current={s.branch.id} base="/library/catalogue" label="Branch" />
      <SectionTabs items={LIB_TABS} at="/library/catalogue" qs={s.qs} />

      <form className="mb-3 flex flex-wrap items-center gap-2" action="/library/catalogue">
        <input type="hidden" name="u" value={s.branch.id} />
        <input name="q" defaultValue={q} placeholder="Title, author, accession number or ISBN" aria-label="Search the catalogue" className={`${inputBase} w-72 max-w-full`} />
        <label className="flex items-center gap-1.5 text-[13px] text-cx-text-2"><input type="checkbox" name="all" value="1" defaultChecked={sp.all === "1"} /> Withdrawn too</label>
        <button className={btnGhost}>Search</button>
      </form>

      {open && (
        <div className="mb-4">
          <Section phone title={open.title} desc={`${open.accession_no} · ${open.copies_total} copies${open.is_active ? "" : " · withdrawn"}`} right={<Link href={base} className={btnGhost}>Close</Link>}>
            {s.canAct && (
              <ActionForm action={saveBook} className="space-y-3">
                <input type="hidden" name="id" value={open.id} />
                <BookFields b={open} />
                <div className="flex flex-wrap gap-2">
                  <Submit className={btnPrimary}>Save</Submit>
                </div>
              </ActionForm>
            )}
            {s.canAct && (
              <div className="mt-2 flex flex-wrap gap-2">
                <ActBtn action={setBookActive} fields={{ id: open.id, active: open.is_active ? "0" : "1" }} label={open.is_active ? "Withdraw from the catalogue" : "Put back in the catalogue"} confirm={open.is_active ? "Withdraw this title? It can be put back later." : undefined} />
                {s.isHead && others.length > 0 && (
                  <ActionForm action={moveBook} className="inline-flex items-center gap-1.5">
                    <input type="hidden" name="id" value={open.id} />
                    <select name="to" aria-label="Move to branch" className={inputBase}>{others.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
                    <Submit className={btnGhost}>Move with its copies</Submit>
                  </ActionForm>
                )}
              </div>
            )}
            <h3 className="mb-2 mt-5 text-[14px] font-semibold text-cx-text">Copies with a barcode or RFID tag</h3>
            {copies.length ? (
              <Table head={[{ label: "Copy" }, { label: "Barcode" }, { label: "RFID tag" }, { label: "Status" }, { label: "" }]}>
                {copies.map((c) => (
                  <tr key={c.id}>
                    <td className={td}>{c.copy_no}</td><td className={td}>{c.barcode ?? "—"}</td><td className={`${td} font-mono text-[12.5px]`}>{c.rfid_tag ?? "—"}</td>
                    <td className={td}><Status tone={c.status === "available" ? "ok" : c.status === "issued" ? "warn" : "off"}>{COPY_STATUS[c.status] ?? c.status}</Status>{c.note ? <span className="ml-1 text-[12px] text-cx-muted">{c.note}</span> : null}</td>
                    <td className={`${td} text-right`}>
                      {s.isHead && others.length > 0 && c.status !== "issued" && (
                        <ActionForm action={moveCopy} className="mb-1 inline-flex gap-1">
                          <input type="hidden" name="copy" value={c.id} />
                          <select name="to" aria-label="Move this copy to" className={inputBase}>{others.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
                          <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Why the copy moves <input name="reason" placeholder="Why" required maxLength={200} aria-label="Why the copy moves" className={`${inputCls} !w-28`} /></label>
                          <Submit className={btnGhost}>Move copy</Submit>
                        </ActionForm>
                      )}
                      {s.canAct && c.status !== "issued" && (
                        <ActionForm action={setCopyStatus} className="inline-flex gap-1">
                          <input type="hidden" name="copy" value={c.id} />
                          <select name="status" defaultValue={c.status} aria-label="Copy status" className={inputBase}>
                            {["available", "repair", "lost", "withdrawn"].map((k) => <option key={k} value={k}>{COPY_STATUS[k]}</option>)}
                          </select>
                          <Submit className={btnGhost}>Set</Submit>
                        </ActionForm>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            ) : <p className="text-[13px] text-cx-muted">No tagged copy yet. Add one here or load a file under Tags and barcodes.</p>}
            {kept.some((d) => d.book_id) && <DetailsForm key={`b${open.id}`} kind="book" record={open.id} rows={kept.filter((d) => d.book_id)} canEdit={s.canAct} />}
            {copies.filter((c) => kept.some((d) => d.copy_id === c.id)).map((c) => (
              <DetailsForm key={c.id} kind="copy" record={c.id} title={`Copy ${c.copy_no}, from your earlier software`} rows={kept.filter((d) => d.copy_id === c.id)} canEdit={s.canAct} />
            ))}
            <h3 className="mb-2 mt-5 text-[14px] font-semibold text-cx-text">Online copies</h3>
            {links.length ? (
              <ul className="space-y-1 text-[13.5px]">
                {links.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center gap-2">
                    <a href={l.url} target="_blank" rel="noopener noreferrer nofollow" className="text-cx-link hover:underline">{l.label}</a>
                    <span className="text-[12px] text-cx-muted">{l.kind}</span>
                    {s.canAct && <ActBtn action={deleteLink} fields={{ id: l.id }} label="Remove" />}
                  </li>
                ))}
              </ul>
            ) : <p className="text-[13px] text-cx-muted">No links yet.</p>}
            {s.canAct && (
              <ActionForm action={saveLink} reset className="mt-2 flex flex-wrap items-end gap-2">
                <input type="hidden" name="book" value={open.id} />
                <div><label className={labelCls} htmlFor="ll">Label</label><input id="ll" name="label" placeholder="E-book (NDL)" maxLength={120} className={inputCls} /></div>
                <div className="min-w-64 flex-1"><label className={labelCls} htmlFor="lu">Web address</label><input id="lu" name="url" type="url" required placeholder="https://" className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="lk">Kind</label><select id="lk" name="kind" className={inputBase}>{["ebook", "journal", "video", "audio", "other"].map((k) => <option key={k} value={k}>{k}</option>)}</select></div>
                <Submit className={btnGhost}>Add link</Submit>
              </ActionForm>
            )}
            {s.canAct && (
              <ActionForm action={addCopy} reset className="mt-3 flex flex-wrap items-end gap-2">
                <input type="hidden" name="book" value={open.id} />
                <div><label className={labelCls} htmlFor="nb">Barcode (one of these two) <span className="text-cx-bad" aria-hidden="true">*</span></label><input id="nb" name="barcode" className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="nt">RFID tag (one of these two) <span className="text-cx-bad" aria-hidden="true">*</span></label><input id="nt" name="tag" className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="nn">Copy number</label><input id="nn" name="copy_no" placeholder="next" inputMode="numeric" className={`${inputCls} !w-24`} /></div>
                <Submit className={btnPrimary}>Add copy</Submit>
              </ActionForm>
            )}
          </Section>
        </div>
      )}

      <Section flush title={`${total} title${total === 1 ? "" : "s"}`}>
        {!books.length ? <Empty>{q ? "Nothing matches." : "No books at this branch yet."}</Empty> : (
          <Table head={[{ label: "Title" }, { label: "Accession" }, { label: "Shelf" }, { label: "Copies", right: true }, { label: "Out", right: true }, { label: "Free", right: true }, { label: "Tagged", right: true }]}>
            {books.map((b) => (
              <tr key={b.id} className={b.is_active ? "" : "opacity-60"}>
                <td className={td}><Link href={`${base}&book=${b.id}${page ? `&p=${page}` : ""}`} className="font-medium text-cx-text hover:underline">{b.title}</Link>
                  <span className="ml-1.5 text-[12.5px] text-cx-muted">{b.author} · {b.category}</span></td>
                <td className={td}>{b.accession_no}</td><td className={td}>{b.shelf ?? "—"}</td>
                <td className={`${td} text-right tabular-nums`}>{b.copies_total}</td><td className={`${td} text-right tabular-nums`}>{b.copies_out}</td>
                <td className={`${td} text-right tabular-nums`}>{b.copies_free}</td><td className={`${td} text-right tabular-nums`}>{b.copies_tagged}</td>
              </tr>
            ))}
          </Table>
        )}
        {total > 50 && (
          <div className="flex items-center justify-between border-t border-cx-line px-5 py-2.5 text-[13px] text-cx-muted">
            <span>Page {page + 1} of {Math.ceil(total / 50)}</span>
            <span className="flex gap-2">
              {page > 0 && <Link className={btnGhost} href={`${base}&p=${page - 1}`}>Previous</Link>}
              {(page + 1) * 50 < total && <Link className={btnGhost} href={`${base}&p=${page + 1}`}>Next</Link>}
            </span>
          </div>
        )}
      </Section>

      {s.canAct && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Section title="Add a book">
            <ActionForm action={saveBook} reset className="space-y-3">
              <input type="hidden" name="branch" value={s.branch.id} />
              <BookFields />
              <Submit className={btnPrimary}>Add to {s.branch.name}</Submit>
            </ActionForm>
          </Section>
          <Section title="Add books from a file" desc="Existing accession numbers are left as they are.">
            <BookImport branch={s.branch.id} />
          </Section>
        </div>
      )}
    </>
  );
}
