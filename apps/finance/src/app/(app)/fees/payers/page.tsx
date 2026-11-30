import Link from "next/link";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Table, td, Empty, inputBase, inputCls, labelCls, btnGhost, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addPayer, importPayers } from "../actions";

export const metadata = { title: "Payers" };
const PAGE = 50;

export default async function Payers({ searchParams }: { searchParams: Promise<{ q?: string; cls?: string; page?: string }> }) {
  const { db, org, caps } = await feeCtx("read");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().replace(/[%_,()\\"*:]/g, " ").trim().slice(0, 60);
  const cls = (sp.cls ?? "").trim().slice(0, 80);
  const page = Math.max(1, Number(sp.page) || 1);
  let query = loose(db).from("payer").select("id, admission_no, name, class_key, section, phone, status", { count: "exact" }).eq("org_id", org.id).order("name").range((page - 1) * PAGE, page * PAGE - 1);
  if (q) query = query.or(`name.ilike.%${q}%,admission_no.ilike.%${q}%`);
  if (cls) query = query.eq("class_key", cls);
  const { data, count } = await query;
  const rows = (data ?? []) as { id: number; admission_no: string; name: string; class_key: string | null; section: string | null; phone: string | null; status: string }[];
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE));
  const link = (p: number) => `/fees/payers?${new URLSearchParams({ ...(q ? { q } : {}), ...(cls ? { cls } : {}), page: String(p) })}`;
  return (
    <div>
      <PageHeader title="Payers" sub="Students or guardians who are billed. Kept in Finance on their own." />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div>
          <form className="mb-3 flex flex-wrap items-center gap-2">
            <label htmlFor="pq" className="sr-only">Search</label>
            <input id="pq" name="q" defaultValue={q} placeholder="Name or admission number" className={`${inputBase} w-64`} />
            <label htmlFor="pc" className="sr-only">Class</label>
            <input id="pc" name="cls" defaultValue={cls} placeholder="Class or course" className={`${inputBase} w-40`} />
            <button className={btnGhost}>Show</button>
          </form>
          <Section flush>
            {rows.length ? (
              <Table head={[{ label: "Admission no" }, { label: "Name" }, { label: "Class" }, { label: "Phone" }]}>
                {rows.map((p) => (
                  <tr key={p.id}><td className={td}>{p.admission_no}</td><td className={td}><Link href={`/fees/payers/${p.id}`} className={linkCls}>{p.name}</Link>{p.status === "left" ? " (left)" : ""}</td>
                    <td className={td}>{p.class_key}{p.section ? ` ${p.section}` : ""}</td><td className={td}>{p.phone}</td></tr>
                ))}
              </Table>
            ) : <Empty>{q || cls ? "Nobody matches." : "No payers yet."}</Empty>}
          </Section>
          {pages > 1 && (
            <p className="mt-3 flex items-center gap-3 text-[13px] text-cx-muted">
              {page > 1 && <Link href={link(page - 1)} className={linkCls}>Previous</Link>}
              Page {page} of {pages}, {count} payers
              {page < pages && <Link href={link(page + 1)} className={linkCls}>Next</Link>}
            </p>
          )}
        </div>
        {caps.setup && (
          <div className="space-y-4">
            <Section title="Add a payer">
              <ActionForm action={addPayer} reset className="grid gap-3">
                <div><label className={labelCls} htmlFor="a-adm">Admission number</label><input id="a-adm" name="admission_no" className={inputCls} required /></div>
                <div><label className={labelCls} htmlFor="a-name">Name</label><input id="a-name" name="name" className={inputCls} required /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className={labelCls} htmlFor="a-cls">Class or course</label><input id="a-cls" name="class_key" className={inputCls} /></div>
                  <div><label className={labelCls} htmlFor="a-sec">Section</label><input id="a-sec" name="section" className={inputCls} /></div>
                </div>
                <div><label className={labelCls} htmlFor="a-g">Guardian</label><input id="a-g" name="guardian_name" className={inputCls} /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className={labelCls} htmlFor="a-ph">Phone</label><input id="a-ph" name="phone" className={inputCls} /></div>
                  <div><label className={labelCls} htmlFor="a-em">Email</label><input id="a-em" name="email" type="email" className={inputCls} /></div>
                </div>
                <div><label className={labelCls} htmlFor="a-cat">Category</label><input id="a-cat" name="category" className={inputCls} placeholder="General, staff ward ..." /></div>
                <div><Submit className={btnPrimary} pending="Adding">Add payer</Submit></div>
              </ActionForm>
            </Section>
            <Section title="Import from a spreadsheet" desc="Paste rows copied as CSV. First row: admission_no, name, class, section, category, guardian, phone, email (admission_no and name are required). Up to 5,000 at a time.">
              <ActionForm action={importPayers} className="grid gap-3">
                <textarea name="csv" rows={6} className={`${inputCls} font-mono text-[12.5px]`} placeholder={"admission_no,name,class,phone\nA101,Asha Rao,5,9876543210"} required />
                <div><Submit className={btnPrimary} pending="Importing">Import</Submit></div>
              </ActionForm>
            </Section>
          </div>
        )}
      </div>
    </div>
  );
}
