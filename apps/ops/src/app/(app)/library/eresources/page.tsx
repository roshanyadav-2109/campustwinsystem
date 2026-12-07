/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { libScope, LIB_TABS } from "@/lib/library/data";
import { SectionTabs, ReadOnlyNote } from "@/lib/library/ui";
import { ACCESS_LABEL, AUDIENCE_LABEL, KIND_LABEL, KIND_ORDER } from "@/lib/library/online";
import { ActBtn } from "@/lib/library/buttons";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveEresource, deleteEresource } from "../online-actions";

export const metadata = { title: "E-resources" };

// The e-library: links to e-books, e-journals, databases and videos that members open in CampusTwin. Nothing is uploaded here.
// Whole institution (not one branch). Who may change it is decided by the database (office, library head, librarian).
export default async function Eresources({ searchParams }: { searchParams: Promise<{ edit?: string; new?: string }> }) {
  const sp = await searchParams;
  const s = await libScope({});
  const wide = s.ctx.readAreas.includes("library");
  const [{ data }, { data: progs }] = wide ? await Promise.all([
    s.ldb.schema("ops").from("library_link").select("id, kind, title, url, note, subject, provider, access, audience, programme_id, file_url, description, active").order("title").limit(1000),
    s.ldb.from("programme").select("id, code, name").order("name").limit(300),
  ]) : [{ data: [] }, { data: [] }];
  const rows = (data ?? []) as any[]; const programmes = (progs ?? []) as any[];
  const label = (p: any) => `${p.name}${p.code ? ` (${p.code})` : ""}`;
  const progName = (id: number | null) => { const p = programmes.find((x) => x.id === id); return p ? label(p) : "a programme"; };
  const editing = sp.new === "1" ? {} : rows.find((r) => String(r.id) === sp.edit) ?? null;
  const e = (editing ?? {}) as any;
  return (
    <>
      <PageHeader title="E-resources" sub="Links to e-books, e-journals, databases and videos. Members open them in CampusTwin; the opening counts go to Online use." />
      <SectionTabs items={LIB_TABS} at="/library/eresources" qs="" />
      <ReadOnlyNote show={s.ctx.readOnly || !s.isHead} what="the e-resources" />
      {!wide ? <Section><Empty>E-resources are managed by the library head and the office.</Empty></Section> : (
        <>
          {editing && s.isHead && (
            <div className="mb-4">
              <Section title={e.id ? "Edit the resource" : "Add an e-resource"} right={<Link href="/library/eresources" className={btnGhost}>Close</Link>}>
                <ActionForm action={saveEresource} className="space-y-3">
                  <input type="hidden" name="id" value={e.id ?? ""} />
                  <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(220px,1fr))]">
                    <div><label className={labelCls} htmlFor="er-t">Title</label><input id="er-t" name="title" defaultValue={e.title ?? ""} maxLength={160} required className={inputCls} /></div>
                    <div><label className={labelCls} htmlFor="er-k">Kind</label>
                      <select id="er-k" name="kind" defaultValue={e.kind ?? "database"} className={inputCls}>{KIND_ORDER.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></div>
                    <div><label className={labelCls} htmlFor="er-u">Link (starts with https://)</label><input id="er-u" name="url" type="url" defaultValue={e.url ?? ""} maxLength={1000} placeholder="https://" required className={inputCls} /></div>
                    <div><label className={labelCls} htmlFor="er-f">File link, optional</label><input id="er-f" name="file_url" type="url" defaultValue={e.file_url ?? ""} maxLength={1000} placeholder="https://" className={inputCls} /></div>
                    <div><label className={labelCls} htmlFor="er-p">Provider, optional</label><input id="er-p" name="provider" defaultValue={e.provider ?? ""} maxLength={120} placeholder="For example INFLIBNET, DELNET, NDLI" className={inputCls} /></div>
                    <div><label className={labelCls} htmlFor="er-s">Subject, optional</label><input id="er-s" name="subject" defaultValue={e.subject ?? ""} maxLength={120} className={inputCls} /></div>
                    <div><label className={labelCls} htmlFor="er-a">How it is reached</label>
                      <select id="er-a" name="access" defaultValue={e.access ?? "open"} className={inputCls}>{Object.entries(ACCESS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
                    <div><label className={labelCls} htmlFor="er-w">Who may see it</label>
                      <select id="er-w" name="audience" defaultValue={e.audience ?? "all"} className={inputCls}>{Object.entries(AUDIENCE_LABEL).filter(([k]) => k !== "program" || programmes.length > 0).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
                    <div><label className={labelCls} htmlFor="er-g">Programme (when seen by one programme)</label>
                      <select id="er-g" name="programme_id" defaultValue={e.programme_id ?? ""} className={inputCls}><option value="">None</option>{programmes.map((p) => <option key={p.id} value={p.id}>{label(p)}</option>)}</select></div>
                    <div><label className={labelCls} htmlFor="er-n">Access note, optional</label><input id="er-n" name="note" defaultValue={e.note ?? ""} maxLength={300} placeholder="For example: log in with the user id given by the library" className={inputCls} /></div>
                  </div>
                  <div><label className={labelCls} htmlFor="er-d">About it, optional</label><textarea id="er-d" name="description" rows={2} maxLength={400} defaultValue={e.description ?? ""} className={inputCls} /></div>
                  <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="active" value="1" defaultChecked={e.active ?? true} /> Shown to members</label>
                  <div><Submit className={btnPrimary}>Save</Submit></div>
                </ActionForm>
              </Section>
            </div>
          )}
          <Section flush title={`${rows.length} e-resource${rows.length === 1 ? "" : "s"}`} right={s.isHead && !editing ? <Link href="/library/eresources?new=1" className={btnPrimary}>Add an e-resource</Link> : undefined}>
            {!rows.length ? <Empty>No e-resources yet. Add N-LIST, DELNET, NDLI or your own e-books and journals.</Empty> : (
              <Table head={[{ label: "Resource" }, { label: "Reached" }, { label: "Seen by" }, { label: "" }]}>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className={td}><span className="font-medium text-cx-text">{r.title}</span> {!r.active && <Status tone="off">Hidden</Status>}
                      <div className="text-[12.5px] text-cx-muted">{[KIND_LABEL[r.kind], r.provider, r.subject].filter(Boolean).join(", ")}</div></td>
                    <td className={td}>{ACCESS_LABEL[r.access] ?? r.access}</td>
                    <td className={td}>{r.audience === "program" ? progName(r.programme_id) : AUDIENCE_LABEL[r.audience] ?? r.audience}</td>
                    <td className={`${td} whitespace-nowrap text-right`}>
                      {s.isHead && (
                        <span className="inline-flex gap-1.5">
                          <Link href={`/library/eresources?edit=${r.id}`} className={btnGhost}>Edit</Link>
                          <ActBtn action={deleteEresource} fields={{ id: r.id }} label="Remove" quiet confirm={`Remove "${r.title}"? Its opening counts stay in Online use.`} />
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Section>
        </>
      )}
    </>
  );
}
