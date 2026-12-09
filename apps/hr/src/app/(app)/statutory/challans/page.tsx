import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { STATES } from "@/lib/states";
import { CHALLAN_KINDS, QUARTERS, currentFy, fyLabel, kindLabel, rupees } from "@/lib/challan";
import { PageHeader, Section, Table, Empty, td, inputCls, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { RequireWhen } from "@/components/require-when";
import { saveChallan } from "./actions";

export const metadata = { title: "Challans" };
export const dynamic = "force-dynamic";

type Row = { id: number; kind: string; period: string | null; fy_start: string | null; quarter: number | null; state: string | null; paid_on: string; amount: number; tax_amt: number;
  bsr_code: string | null; serial_no: string | null; trrn: string | null; challan_no: string | null; ref_no: string | null; has_receipt: boolean; void: boolean; allocated: number };
type Month = { month: string; deducted: number; people: number; allocated: number; people_open: number };

const mon = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });
const day = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const ref = (r: Row) => (r.kind === "tds" ? `BSR ${r.bsr_code} · serial ${r.serial_no}` : r.kind === "pf" ? `TRRN ${r.trrn}` : r.kind === "esi" ? `Challan ${r.challan_no}` : r.ref_no ?? "");

// Challans for PF, ESI, Professional Tax, Labour Welfare Fund and TDS, and which TDS challan paid whose tax.
export default async function Challans({ searchParams }: { searchParams: Promise<{ fy?: string; q?: string; kind?: string }> }) {
  const sp = await searchParams;
  const ctx = await getCtx();
  if (!ctx.roles.some((r) => ["payroll", "hr_head", "accounts"].includes(r))) redirect("/home");
  const fy = sp.fy && /^\d{4}-04-01$/.test(sp.fy) ? sp.fy : currentFy();
  const q = [1, 2, 3, 4].includes(Number(sp.q)) ? Number(sp.q) : 1;
  const kind = CHALLAN_KINDS.some((k) => k[0] === sp.kind) ? sp.kind : undefined;
  const db = loose(ctx.db);
  const [{ data: quarter }, { data: rows }] = await Promise.all([
    db.rpc("tds_quarter", { p_org: ctx.org.id, p_fy: fy, p_quarter: q }),
    db.rpc("challans_list", { p_org: ctx.org.id, p_kind: kind ?? null, p_from: null, p_to: null }),
  ]);
  const months = (quarter?.months ?? []) as Month[];
  const list = (rows ?? []) as Row[];
  const open = months.reduce((n, m) => n + m.people_open, 0);
  const today = new Date().toISOString().slice(0, 10);
  const field = "min-w-0";
  return (
    <div className="max-w-[980px] space-y-6">
      <PageHeader title="Challans">
        <Link href="/statutory/challans/form138" className={btnGhost}>Form 138 file</Link>
      </PageHeader>

      <Section title="Tax deducted on salary, by quarter" desc="Each month's tax must be put on a TDS challan before the return can be made. Open a challan to put people on it.">
        <form method="get" className="mb-4 flex flex-wrap items-end gap-3">
          <div><label htmlFor="fy" className={labelCls}>Year starting</label><input id="fy" name="fy" type="date" defaultValue={fy} className={inputCls} /></div>
          <div><label htmlFor="q" className={labelCls}>Quarter</label>
            <select id="q" name="q" defaultValue={String(q)} className={inputCls}>{QUARTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          <button className={btnGhost}>Show</button>
        </form>
        <Table head={[{ label: "Month" }, { label: "Tax deducted", right: true }, { label: "On challans", right: true }, { label: "People not yet on a challan", right: true }]}>
          {months.map((m) => (
            <tr key={m.month}>
              <td className={td}>{mon(m.month)}</td>
              <td className={td + " text-right tabular-nums"}>{rupees(m.deducted)}</td>
              <td className={td + " text-right tabular-nums"}>{rupees(m.allocated)}</td>
              <td className={td + " text-right tabular-nums"}>{m.people_open ? <span className="text-cx-bad">{m.people_open}</span> : "0"}</td>
            </tr>
          ))}
        </Table>
        <p className="mt-3 text-[13px] text-cx-muted">
          Tax year {fyLabel(fy)}, quarter {q}: {open ? `${open} people still have tax that is not on a challan.` : "all tax deducted is on challans."}{" "}
          {(quarter?.challans ?? []).length ? `${(quarter.challans as unknown[]).length} challans recorded.` : "No TDS challan recorded yet."}
        </p>
      </Section>

      <Section title="Record a challan" desc="Fill in what is printed on the bank receipt or the ECR challan. A receipt can be attached after saving.">
        <div className="space-y-2">
          <details className="rounded-md border border-cx-line p-3" open>
            <summary className="cursor-pointer text-[13.5px] font-medium">TDS (income tax on salary)</summary>
            <ActionForm action={saveChallan} className="mt-3 grid gap-3 sm:grid-cols-3" reset>
              <input type="hidden" name="kind" value="tds" />
              <div className={field}><label className={labelCls} htmlFor="t_fy">Return for the year starting</label><input id="t_fy" name="fy_start" type="date" defaultValue={fy} required className={inputCls} /></div>
              <div className={field}><label className={labelCls} htmlFor="t_q">Quarter</label><select required id="t_q" name="quarter" defaultValue={String(q)} className={inputCls}>{QUARTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
              <div className={field}><label className={labelCls} htmlFor="t_paid">Date of payment</label><input id="t_paid" name="paid_on" type="date" max={today} required className={inputCls} /></div>
              <div className={field}><label className={labelCls} htmlFor="t_bsr">BSR code (7 digits)</label><input id="t_bsr" name="bsr_code" inputMode="numeric" pattern="[0-9]{7}" maxLength={7} required className={inputCls} /></div>
              <div className={field}><label className={labelCls} htmlFor="t_ser">Challan serial number</label><input id="t_ser" name="serial_no" inputMode="numeric" pattern="[0-9]{1,5}" maxLength={5} required className={inputCls} /></div>
              <div className={field}><label className={labelCls} htmlFor="t_mh">Minor head</label><select required id="t_mh" name="minor_head" defaultValue="200" className={inputCls}><option value="200">200 tax payable by taxpayer</option><option value="400">400 regular assessment</option><option value="100">100 advance tax</option></select></div>
              <div className={field}><label className={labelCls} htmlFor="t_tax">Income tax (whole rupees)</label><input id="t_tax" name="tax_amt" type="number" min={0} step={1} required className={inputCls} /></div>
              <div className={field}><label className={labelCls} htmlFor="t_int">Interest</label><input id="t_int" name="interest_amt" type="number" min={0} step={1} defaultValue={0} className={inputCls} /></div>
              <div className={field}><label className={labelCls} htmlFor="t_fee">Fee</label><input id="t_fee" name="fee_amt" type="number" min={0} step={1} defaultValue={0} className={inputCls} /></div>
              <div className={field}><label className={labelCls} htmlFor="t_pen">Penalty</label><input id="t_pen" name="penalty_amt" type="number" min={0} step={1} defaultValue={0} className={inputCls} /></div>
              <div className={field + " sm:col-span-2"}><label className={labelCls} htmlFor="t_note">Note</label><input id="t_note" name="note" maxLength={300} className={inputCls} /></div>
              <div className="sm:col-span-3"><Submit className={btnPrimary} pending="Saving">Save TDS challan</Submit></div>
            </ActionForm>
          </details>
          <details className="rounded-md border border-cx-line p-3">
            <summary className="cursor-pointer text-[13.5px] font-medium">Provident Fund, ESI, Professional Tax or Labour Welfare Fund</summary>
            <ActionForm action={saveChallan} className="mt-3 grid gap-3 sm:grid-cols-3" reset>
              <div className={field}><label className={labelCls} htmlFor="o_kind">Kind</label><select required id="o_kind" name="kind" defaultValue="pf" className={inputCls}>{CHALLAN_KINDS.filter((k) => k[0] !== "tds").map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
              <div className={field}><label className={labelCls} htmlFor="o_period">For the wage month</label><input id="o_period" name="period" type="month" required className={inputCls} /></div>
              <div className={field}><label className={labelCls} htmlFor="o_paid">Date of payment</label><input id="o_paid" name="paid_on" type="date" max={today} required className={inputCls} /></div>
              <div className={field}><label className={labelCls} htmlFor="o_amt">Amount paid</label><input id="o_amt" name="amount" type="number" min={0} step="0.01" required className={inputCls} /></div>
              <RequireWhen field="kind" values={["pf"]} className={field}><label className={labelCls} htmlFor="o_trrn">PF: TRRN (13 digits)</label><input id="o_trrn" name="trrn" data-req inputMode="numeric" maxLength={13} className={inputCls} /></RequireWhen>
              <RequireWhen field="kind" values={["esi"]} className={field}><label className={labelCls} htmlFor="o_cn">ESI: challan number</label><input id="o_cn" name="challan_no" data-req maxLength={40} className={inputCls} /></RequireWhen>
              <RequireWhen field="kind" values={["pt", "lwf"]} className={field}><label className={labelCls} htmlFor="o_state">PT and LWF: state</label><select id="o_state" name="state" data-req defaultValue="" className={inputCls}><option value="">Not needed for PF or ESI</option>{STATES.map((s) => <option key={s}>{s}</option>)}</select></RequireWhen>
              <div className={field}><label className={labelCls} htmlFor="o_ref">Receipt or GRN number</label><input id="o_ref" name="ref_no" maxLength={60} className={inputCls} /></div>
              <div className={field}><label className={labelCls} htmlFor="o_note">Note</label><input id="o_note" name="note" maxLength={300} className={inputCls} /></div>
              <div className="sm:col-span-3"><Submit className={btnPrimary} pending="Saving">Save challan</Submit></div>
            </ActionForm>
          </details>
        </div>
      </Section>

      <Section title="Challans recorded" flush right={
        <form method="get" className="flex items-center gap-2">
          <input type="hidden" name="fy" value={fy} /><input type="hidden" name="q" value={q} />
          <select name="kind" defaultValue={kind ?? ""} aria-label="Kind" className={inputCls}><option value="">All kinds</option>{CHALLAN_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <button className={btnGhost}>Filter</button>
        </form>}>
        {list.length === 0 ? <Empty>No challans recorded yet.</Empty> : (
          <Table head={[{ label: "Paid on" }, { label: "Kind" }, { label: "For" }, { label: "Reference" }, { label: "Amount", right: true }, { label: "On people", right: true }, { label: "" }]}>
            {list.map((r) => (
              <tr key={r.id} className={r.void ? "opacity-60" : ""}>
                <td className={td}>{day(r.paid_on)}</td>
                <td className={td}>{kindLabel(r.kind)}{r.void ? " (cancelled)" : ""}</td>
                <td className={td}>{r.kind === "tds" ? `Q${r.quarter} ${r.fy_start ? fyLabel(r.fy_start) : ""}` : `${r.period ? mon(r.period) : ""}${r.state ? " · " + r.state : ""}`}</td>
                <td className={td}>{ref(r)}{r.has_receipt ? " · receipt" : ""}</td>
                <td className={td + " text-right tabular-nums"}>{rupees(r.amount)}</td>
                <td className={td + " text-right tabular-nums"}>{r.kind === "tds" ? `${rupees(r.allocated)} of ${rupees(r.tax_amt)}` : ""}</td>
                <td className={td + " text-right"}><Link href={`/statutory/challans/${r.id}`} className={linkCls}>Open</Link></td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </div>
  );
}
