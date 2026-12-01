import { requireOperator } from "@/lib/operator";
import { loose } from "@/lib/loose";
import { fmtDate, todayIST } from "@/lib/format";
import { Section, Table, td, Empty, Status, inputBase, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { extendTrial, setPlan, suspendOrg, reactivateOrg, raiseInvoice, raiseAll } from "./actions";

export const metadata = { title: "Customers" };
export const dynamic = "force-dynamic";

type Row = { org_id: string; name: string; kind: string; state: string | null; owner_email: string | null; status: string; plan_name: string | null; trial_ends_at: string | null; paid_until: string | null; students: number; writable: boolean; open_invoices: number; created_at: string };

const PLANS: [string, string][] = [["plc_standard", "Placement"], ["plc_large", "Placement Plus"]];

export default async function Customers() {
  const ctx = await requireOperator();
  const { data } = await loose(ctx.db).rpc("console_orgs");
  const rows = (data ?? []) as Row[];
  const month = todayIST().slice(0, 7);
  const trials = rows.filter((r) => r.status === "trial").length;

  return (
    <Section title={`${rows.length} customers`} desc={`${trials} on a trial. Prices and plans are provisional until set in core.plan.`} flush
      right={<ActionForm action={raiseAll} className="flex items-center gap-2">
        <label htmlFor="ra-month" className="sr-only">Month</label>
        <input id="ra-month" name="month" type="month" defaultValue={month} className={`${inputBase} w-auto`} />
        <Submit className={btnGhost} pending="Raising">Raise all invoices</Submit>
      </ActionForm>}>
      {rows.length ? (
        <Table head={[{ label: "Organisation" }, { label: "Status" }, { label: "Plan" }, { label: "Students", right: true }, { label: "Actions" }]}>
          {rows.map((r) => (
            <tr key={r.org_id} className="align-top">
              <td className={td}><span className="text-cx-text">{r.name}</span><span className="block text-[12.5px] text-cx-muted">{[r.kind, r.state].filter(Boolean).join(" · ")}{r.owner_email ? ` · ${r.owner_email}` : ""}</span><span className="block text-[12px] text-cx-faint">Joined {fmtDate(r.created_at.slice(0, 10))}</span></td>
              <td className={td}>
                <Status tone={r.status === "paused" ? "bad" : !r.writable ? "warn" : r.status === "active" ? "ok" : "off"}>
                  {r.status === "trial" ? `Trial to ${fmtDate(r.trial_ends_at?.slice(0, 10))}` : r.status === "active" ? `Paid to ${fmtDate(r.paid_until?.slice(0, 10))}` : r.status === "paused" ? "Suspended" : r.status}
                </Status>
                {!r.writable && r.status !== "paused" && <span className="block text-[12px] text-cx-warn">Read-only</span>}
                {r.open_invoices > 0 && <span className="block text-[12px] text-cx-muted">{r.open_invoices} open invoice{r.open_invoices > 1 ? "s" : ""}</span>}
              </td>
              <td className={td}>
                <ActionForm action={setPlan} className="flex items-center gap-1">
                  <input type="hidden" name="org" value={r.org_id} />
                  <label htmlFor={`pl-${r.org_id}`} className="sr-only">Plan</label>
                  <select id={`pl-${r.org_id}`} name="plan" defaultValue={PLANS.find(([, n]) => n === r.plan_name)?.[0] ?? "plc_standard"} className={`${inputBase} w-auto`}>
                    {PLANS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
                  </select>
                  <Submit className={btnGhost} pending="Saving">Set</Submit>
                </ActionForm>
              </td>
              <td className={`${td} text-right tabular-nums`}>{r.students}</td>
              <td className={td}>
                <div className="flex flex-wrap items-center gap-2">
                  <ActionForm action={extendTrial} className="flex items-center gap-1">
                    <input type="hidden" name="org" value={r.org_id} />
                    <label htmlFor={`ex-${r.org_id}`} className="sr-only">Days to extend</label>
                    <input id={`ex-${r.org_id}`} name="days" type="number" min={1} max={90} defaultValue={7} className={`${inputBase} w-16`} />
                    <Submit className={btnGhost} pending="Extending">Extend trial</Submit>
                  </ActionForm>
                  <ActionForm action={raiseInvoice}>
                    <input type="hidden" name="org" value={r.org_id} /><input type="hidden" name="month" value={month} />
                    <Submit className={btnGhost} pending="Raising">Invoice {month}</Submit>
                  </ActionForm>
                  {r.status === "paused" ? (
                    <ActionForm action={reactivateOrg}><input type="hidden" name="org" value={r.org_id} /><Submit className={btnGhost} pending="Reactivating">Reactivate</Submit></ActionForm>
                  ) : (
                    <ActionForm action={suspendOrg}><input type="hidden" name="org" value={r.org_id} /><Submit className={btnQuiet} pending="Suspending">Suspend</Submit></ActionForm>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </Table>
      ) : <Empty>No Placement customers yet.</Empty>}
    </Section>
  );
}
