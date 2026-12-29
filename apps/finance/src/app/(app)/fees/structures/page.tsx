import Link from "next/link";
import { feeCtx, HEAD_KINDS, campusCatalog } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addHead, addStructure, toggleTuition } from "../actions";

export const metadata = { title: "What fees you charge" };

export default async function Structures() {
  const { db, org, books } = await feeCtx("setup");
  const l = loose(db);
  const [heads, structs, accts, campuses] = await Promise.all([
    l.from("fee_head").select("id, name, kind, is_tuition, account:account!fee_head_org_id_account_id_fkey(code, name)").eq("org_id", org.id).order("name"),
    l.from("fee_structure").select("id, name, fy, class_key, active, campus_school_id").eq("org_id", org.id).order("fy", { ascending: false }).order("name").limit(300),
    db.from("account").select("id, code, name, root_type").eq("org_id", org.id).eq("is_group", false).eq("active", true).in("root_type", ["income", "liability"]).order("code"),
    campusCatalog(org.id),
  ]);
  const campusName = (cid: number | null) => campuses.find((c) => c.id === cid)?.name ?? "";
  const kindName = Object.fromEntries(HEAD_KINDS);
  return (
    <div>
      <PageHeader title="What fees you charge"><Link href="/fees/years" className={btnGhost}>Fee years and due dates</Link></PageHeader>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Section title="Types of fees" desc={books ? "Where each head goes in the books: an income account, or a liability account for deposits." : undefined}>
          {(heads.data ?? []).length ? (
            <Table head={[{ label: "Type of fee" }, { label: "Kind" }, ...(books ? [{ label: "Account" }] : []), { label: "Tuition" }]}>
              {(heads.data as { id: number; name: string; kind: string; is_tuition: boolean; account: { code: string; name: string } | null }[]).map((h) => (
                <tr key={h.id}><td className={td}>{h.name}</td><td className={td}>{kindName[h.kind]}</td>{books && <td className={td}>{h.account ? `${h.account.code} ${h.account.name}` : ""}</td>}
                  <td className={td}>
                    <ActionForm action={toggleTuition} className="flex items-center gap-2"><input type="hidden" name="id" value={h.id} /><input type="hidden" name="on" value={h.is_tuition ? "0" : "1"} />
                      <span>{h.is_tuition ? "Yes" : "No"}</span><Submit className={btnQuiet} pending="Saving">{h.is_tuition ? "Not tuition" : "Mark tuition"}</Submit></ActionForm>
                  </td></tr>
              ))}
            </Table>
          ) : <Empty>No heads yet.</Empty>}
          <ActionForm action={addHead} reset className="mt-4 grid gap-3 sm:grid-cols-2">
            <div><label className={labelCls} htmlFor="h-name">Name</label><input id="h-name" name="name" className={inputCls} placeholder="Tuition fee" required /></div>
            <div><label className={labelCls} htmlFor="h-kind">Kind</label><select required id="h-kind" name="kind" className={inputCls}>{HEAD_KINDS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
            {books && <div className="sm:col-span-2"><label className={labelCls} htmlFor="h-acc">Account credited</label>
              <select id="h-acc" name="account_id" className={inputCls} required><option value="">Choose</option>{(accts.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>}
            <label className="flex items-center gap-2 text-[13px] text-cx-text-2 sm:col-span-2"><input type="checkbox" name="is_tuition" /> Tuition fee (counts for the tuition fee certificate, section 80C)</label>
            <div><Submit className={btnPrimary} pending="Adding">Add type of fee</Submit></div>
          </ActionForm>
        </Section>
        <Section title="Structures" desc={campuses.length ? "Structures of CampusTwin classes are made per academic year under Fee years and due dates. For a student who is not in CampusTwin, write the same class here and on the student." : "One per class, course or programme and year. Write the class exactly as on the student."}>
          {(structs.data ?? []).length ? (
            <Table head={[{ label: "Structure" }, { label: "Year" }, { label: "Applies to" }, ...(campuses.length > 1 ? [{ label: "Campus" }] : [])]}>
              {(structs.data as { id: number; name: string; fy: string; class_key: string; campus_school_id: number | null }[]).map((s) => (
                <tr key={s.id}><td className={td}><Link href={`/fees/structures/${s.id}`} className={linkCls}>{s.name}</Link></td><td className={td}>{s.fy}</td><td className={td}>{s.class_key}</td>
                  {campuses.length > 1 && <td className={td}>{campusName(s.campus_school_id)}</td>}</tr>
              ))}
            </Table>
          ) : <Empty>No structures yet.</Empty>}
          <ActionForm action={addStructure} reset className="mt-4 grid gap-3 sm:grid-cols-3">
            <div><label className={labelCls} htmlFor="s-name">Name</label><input id="s-name" name="name" className={inputCls} placeholder="Class 5 fees" required /></div>
            <div><label className={labelCls} htmlFor="s-fy">Year</label><input id="s-fy" name="fy" className={inputCls} placeholder="2026-27" required /></div>
            <div><label className={labelCls} htmlFor="s-cls">Applies to</label><input id="s-cls" name="class_key" className={inputCls} placeholder="5" required /></div>
            <div><Submit className={btnPrimary} pending="Adding">Add structure</Submit></div>
          </ActionForm>
        </Section>
      </div>
      <p className="mt-3 text-[12.5px] text-cx-faint">Taxable heads are not billed here; bill them as invoices.</p>
    </div>
  );
}
