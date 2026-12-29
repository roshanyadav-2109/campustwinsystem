import Link from "next/link";
import { notFound } from "next/navigation";
import { feeCtx, campusCatalog, classWord } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addStructureLine, deleteStructureLine, addInstalment, deleteInstalment, runDemands } from "../../actions";

export const metadata = { title: "Fee structure" };

export default async function Structure({ params }: { params: Promise<{ id: string }> }) {
  const { db, org } = await feeCtx("setup");
  const { id: raw } = await params;
  if (!/^\d+$/.test(raw)) notFound();
  const id = Number(raw), l = loose(db);
  const [{ data: st }, lines, inst, heads, cnt] = await Promise.all([
    l.from("fee_structure").select("id, name, fy, class_key, campus_school_id, campus_class_id, academic_year_id, plan_id").eq("org_id", org.id).eq("id", id).maybeSingle(),
    l.from("fee_structure_line").select("id, amount, split, head:fee_head!fee_structure_line_org_id_head_id_fkey(id, name, kind)").eq("structure_id", id).order("id"),
    l.from("fee_instalment").select("id, no, label, due_date, percent").eq("structure_id", id).order("no"),
    l.from("fee_head").select("id, name, kind").eq("org_id", org.id).eq("active", true).order("name"),
    l.from("payer").select("id", { count: "exact", head: true }).eq("org_id", org.id).eq("status", "active"),
  ]);
  if (!st) notFound();
  // 0862: a campus structure bills the students enrolled in its class in its academic year, and follows the year's instalment plan
  const campus = st.campus_school_id ? (await campusCatalog(org.id)).find((c) => c.id === st.campus_school_id) ?? null : null;
  const yr = campus?.years.find((y) => y.id === st.academic_year_id) ?? null;
  const he = !!campus?.higher_ed;
  const planned = !!st.plan_id;
  const who = campus ? `the students enrolled in ${st.class_key} in ${yr?.name ?? st.fy}${campus ? ` at ${campus.name}` : ""}` : `students in "${st.class_key}"`;
  const lineRows = (lines.data ?? []) as { id: number; amount: number; split: boolean; head: { id: number; name: string; kind: string } }[];
  const instRows = (inst.data ?? []) as { id: number; no: number; label: string; due_date: string; percent: number }[];
  const pct = instRows.reduce((s, i) => s + Number(i.percent), 0);
  const total = lineRows.reduce((s, r) => s + Number(r.amount), 0);
  return (
    <div>
      <PageHeader title={st.name} sub={campus ? `${classWord(he)} ${st.class_key}, academic year ${yr?.name ?? st.fy}${campus ? `, ${campus.name}` : ""}` : `${st.fy}, applies to students in "${st.class_key}"`}>
        <Link href="/fees/structures" className={btnGhost}>All structures</Link>
      </PageHeader>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Section title="Types of fees, for a year" flush>
          {!!lineRows.length && <b className="block px-4 pb-3 text-[23px] font-bold leading-8 tracking-[-0.02em] tabular-nums">₹{amt(total)}</b>}
          {lineRows.length ? (
            <Table head={[{ label: "Type of fee" }, { label: "Yearly", right: true }, { label: "Billing" }, { label: "" }]}>
              {lineRows.map((r) => (
                <tr key={r.id}><td className={td}>{r.head.name}</td><td className={`${td} text-right tabular-nums`}>{amt(r.amount)}</td>
                  <td className={td}>{r.split ? "Spread over instalments" : "First instalment"}</td>
                  <td className={`${td} text-right`}><ActionForm action={deleteStructureLine}><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm></td></tr>
              ))}
            </Table>
          ) : <Empty>No heads in this structure yet.</Empty>}
          <ActionForm action={addStructureLine} reset className="grid gap-3 border-t border-cx-line p-5 sm:grid-cols-3">
            <input type="hidden" name="structure_id" value={id} />
            <div><label className={labelCls} htmlFor="l-head">Head</label><select id="l-head" name="head_id" className={inputCls} required><option value="">Choose</option>{(heads.data ?? []).map((h: { id: number; name: string }) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></div>
            <div><label className={labelCls} htmlFor="l-amt">Yearly amount</label><input id="l-amt" name="amount" inputMode="decimal" className={inputCls} required /></div>
            <label className="flex items-end gap-2 pb-2 text-[13px] text-cx-text-2"><input type="checkbox" name="split" defaultChecked /> Spread over instalments</label>
            <div><Submit className={btnPrimary} pending="Adding">Add type of fee</Submit></div>
          </ActionForm>
        </Section>
        <Section title="Instalments" desc={planned ? "From the instalment plan of the year." : `${pct}% planned. It must add up to 100 before fees can be billed.`} flush>
          {instRows.length ? (
            <Table head={[{ label: "No" }, { label: "Name" }, { label: "Due" }, { label: "Percent", right: true }, { label: "" }]}>
              {instRows.map((r) => (
                <tr key={r.id}><td className={td}>{r.no}</td><td className={td}>{r.label}</td><td className={td}>{fmtDate(r.due_date)}</td><td className={`${td} text-right tabular-nums`}>{Number(r.percent)}</td>
                  <td className={`${td} text-right`}>{!planned && <ActionForm action={deleteInstalment}><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>}</td></tr>
              ))}
            </Table>
          ) : <Empty>No instalments yet.</Empty>}
          {planned ? (
            <p className="border-t border-cx-line px-5 py-3 text-[13px]"><Link href={`/fees/years?campus=${st.campus_school_id}&year=${st.academic_year_id}`} className={linkCls}>Change the plan of the year</Link></p>
          ) : <ActionForm action={addInstalment} reset className="grid gap-3 border-t border-cx-line p-5 sm:grid-cols-4">
            <input type="hidden" name="structure_id" value={id} />
            <div><label className={labelCls} htmlFor="i-no">No</label><input id="i-no" name="no" inputMode="numeric" className={inputCls} defaultValue={instRows.length + 1} required /></div>
            <div><label className={labelCls} htmlFor="i-label">Name</label><input id="i-label" name="label" className={inputCls} placeholder="Term 1" required /></div>
            <div><label className={labelCls} htmlFor="i-due">Due date</label><input id="i-due" type="date" name="due_date" className={inputCls} required /></div>
            <div><label className={labelCls} htmlFor="i-pct">Percent</label><input id="i-pct" name="percent" inputMode="decimal" className={inputCls} required /></div>
            <div><Submit className={btnPrimary} pending="Adding">Add instalment</Submit></div>
          </ActionForm>}
        </Section>
      </div>
      {instRows.length > 0 && lineRows.length > 0 && pct === 100 && (
        <div className="mt-4">
          <Section title="Bill fees" desc={`Bills ${who} who have not been billed for the instalment. Running it again bills nobody twice. Approved and automatic concessions are applied; mid-year joiners are not billed for instalments that were over before they joined.`}>
            <ActionForm action={runDemands} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="structure_id" value={id} />
              <div><label className={labelCls} htmlFor="r-no">Instalment</label><select required id="r-no" name="instalment" className={inputCls}>{instRows.map((i) => <option key={i.no} value={i.no}>{i.no}. {i.label}</option>)}</select></div>
              <div><label className={labelCls} htmlFor="r-date">Bill date</label><input id="r-date" type="date" name="date" defaultValue={todayIST()} className={inputCls} /></div>
              <Submit className={btnPrimary} pending="Billing">Bill fees</Submit>
              <span className="pb-2 text-[12.5px] text-cx-muted">{cnt.count ?? 0} active students in the organisation</span>
            </ActionForm>
          </Section>
        </div>
      )}
    </div>
  );
}
