import Link from "next/link";
import { requireGivingOffice } from "@/lib/giving-access";
import { loose } from "@/lib/loose";
import { todayIST, fmtDate, inr, MODE_LABEL } from "@/lib/format";
import { dayOffset } from "@/lib/giving";
import { PageHeader, Section, Empty, Status, Table, td, btnPrimary, btnQuiet, inputCls, labelCls, linkCls, Kpi, kpiStrip } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { cancelDues, recordDues, savePlan, togglePlan } from "../../giving/actions";

export const metadata = { title: "Membership dues" };

type Plan = { id: number; name: string; kind: string; amount: number; active: boolean };
type Ms = { id: number; member_id: number; plan_name: string; kind: string; amount: number; status: string; starts_on: string | null; ends_on: string | null; receipt_number: string | null; is_test: boolean };

export default async function MembershipOffice({ searchParams }: { searchParams: Promise<{ member?: string }> }) {
  const { db, org, isFinance } = await requireGivingOffice();
  const sp = await searchParams;
  const l = loose(db);
  const today = todayIST();
  const memberId = Number(sp.member) || null;
  const [{ data: plans }, { data: ms }, { data: members }] = await Promise.all([
    l.from("member_plan").select("id, name, kind, amount, active").eq("org_id", org.id).order("amount"),
    l.from("membership").select("id, member_id, plan_name, kind, amount, status, starts_on, ends_on, receipt_number, is_test").eq("org_id", org.id).neq("status", "pending").order("created_at", { ascending: false }).limit(500),
    l.from("member").select("id, full_name, batch_year").eq("org_id", org.id).eq("status", "verified").order("full_name").limit(2000),
  ]);
  const names = new Map(((members ?? []) as { id: number; full_name: string }[]).map((m) => [m.id, m.full_name]));
  const list = (ms ?? []) as Ms[];
  const live = list.filter((m) => m.status === "active" && !m.is_test && (m.kind === "lifetime" || (m.ends_on ?? "") >= today));
  const soon = live.filter((m) => m.kind === "annual" && (m.ends_on ?? "") <= dayOffset(30));

  return (
    <div>
      <PageHeader title="Membership dues" keep sub="Alumni association plans and dues. Dues are not donations: they have their own receipts (MEM) and no 80G." />
      <div className={kpiStrip}>
        <Kpi label="Active members" value={live.length} />
        <Kpi label="Lifetime" value={live.filter((m) => m.kind === "lifetime").length} />
        <Kpi label="Renewing within 30 days" value={soon.length} sub="members get an in-app reminder" />
        <Kpi label="Dues this year" value={inr(live.reduce((t, m) => t + Number(m.amount), 0))} />
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Section flush>
          {list.length ? (
            <Table head={[{ label: "Member" }, { label: "Plan" }, { label: "Period" }, { label: "Receipt" }, { label: "" }]}>
              {list.map((m) => (
                <tr key={m.id} className={m.status === "cancelled" || m.status === "expired" ? "text-cx-faint" : ""}>
                  <td className={td}><Link href={`/office/alumni/${m.member_id}`} className={linkCls}>{names.get(m.member_id) ?? `Member ${m.member_id}`}</Link></td>
                  <td className={td}>{m.plan_name} · {inr(m.amount)}</td>
                  <td className={td}>{m.kind === "lifetime" ? "Lifetime" : `${fmtDate(m.starts_on)} to ${fmtDate(m.ends_on)}`} <Status tone={m.status === "active" ? "ok" : "off"}>{m.status}{m.is_test ? " (test)" : ""}</Status></td>
                  <td className={td}>{m.receipt_number ? <Link href={`/giving/membership/${m.id}`} className={linkCls}>{m.receipt_number}</Link> : m.is_test ? "Test" : ""}</td>
                  <td className={td}>{isFinance && m.status === "active" && (
                    <ActionForm action={cancelDues} className="flex items-center gap-1"><input type="hidden" name="id" value={m.id} /><label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason <input name="reason" required minLength={3} maxLength={300} placeholder="Reason" aria-label="Reason" className={`${inputCls} w-28`} /></label><Submit className={btnQuiet}>Cancel</Submit></ActionForm>
                  )}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No memberships yet.</Empty>}
        </Section>
        <div className="space-y-4">
          <Section title="Plans">
            <ul className="mb-3 divide-y divide-cx-line">
              {((plans ?? []) as Plan[]).map((p) => (
                <li key={p.id} className={`flex items-center justify-between gap-2 py-2 text-[13.5px] ${p.active ? "" : "opacity-60"}`}>
                  <span>{p.name} · {p.kind === "lifetime" ? "lifetime" : "one year"} · {inr(p.amount)}</span>
                  {isFinance && <ActionForm action={togglePlan}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="active" value={p.active ? "0" : "1"} /><Submit className={btnQuiet}>{p.active ? "Close" : "Reopen"}</Submit></ActionForm>}
                </li>
              ))}
              {!(plans ?? []).length && <li className="py-2 text-[13px] text-cx-muted">No plans yet.</li>}
            </ul>
            {isFinance && (
              <ActionForm action={savePlan} reset className="grid grid-cols-2 gap-2">
                <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Plan name <input name="name" required maxLength={80} placeholder="Annual member" aria-label="Plan name" className={`${inputCls} col-span-2`} /></label>
                <select name="kind" defaultValue="annual" aria-label="Kind" className={inputCls}><option value="annual">Annual</option><option value="lifetime">Lifetime</option></select>
                <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Amount <input name="amount" required inputMode="decimal" placeholder="Amount ₹" aria-label="Amount" className={inputCls} /></label>
                <Submit className={`${btnPrimary} col-span-2`} pending="Adding">Add plan</Submit>
              </ActionForm>
            )}
          </Section>
          {isFinance && (plans ?? []).length > 0 && (
            <Section title="Record dues" desc="Cheque, cash, bank transfer or UPI received by the office.">
              <ActionForm action={recordDues} reset className="space-y-3">
                <div><label htmlFor="member_id" className={labelCls}>Alumnus</label><select id="member_id" name="member_id" required defaultValue={memberId ?? ""} className={inputCls}><option value="" disabled>Choose</option>{((members ?? []) as { id: number; full_name: string; batch_year: number | null }[]).map((m) => <option key={m.id} value={m.id}>{m.full_name}{m.batch_year ? ` (${m.batch_year})` : ""}</option>)}</select></div>
                <div><label htmlFor="plan_id" className={labelCls}>Plan</label><select id="plan_id" name="plan_id" required className={inputCls}>{((plans ?? []) as Plan[]).filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name} ({inr(p.amount)})</option>)}</select></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label htmlFor="mode" className={labelCls}>Paid by</label><select id="mode" name="mode" defaultValue="upi" className={inputCls}>{Object.entries(MODE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                  <div><label htmlFor="paid_on" className={labelCls}>Date</label><input id="paid_on" name="paid_on" type="date" required defaultValue={today} max={today} className={inputCls} /></div>
                </div>
                <div><label htmlFor="reference" className={labelCls}>Cheque or UPI reference</label><input id="reference" name="reference" maxLength={80} className={inputCls} /></div>
                <Submit className={btnPrimary} pending="Recording">Record dues</Submit>
              </ActionForm>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
