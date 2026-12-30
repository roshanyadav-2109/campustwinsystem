import { Who } from "@/components/who";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { inr } from "@/lib/payroll";
import { PageHeader, Section, Table, td, tdHide, Empty, btnGhost, btnPrimary, btnDanger } from "@/components/ui";
import { decideOpening } from "./actions";
import { OpeningClient } from "@/components/opening/opening-client";

export const metadata = { title: "Starting balances" };

type Row = { id: number; employee_id: number; as_of: string; ytd_gross: number; ytd_tds: number; prev_employer_income: number; prev_employer_tds: number };

// For organisations that start Eternity part-way through the year: income and tax so far, and leave balances.
export default async function OpeningBalances() {
  const ctx = await getCtx();
  const lv = loose(ctx.db);
  const { data: types } = await lv.rpc("opening_leave_types", { p_org: ctx.org.id });
  const mayPay = ctx.roles.includes("payroll") || ctx.roles.includes("hr_head");
  const mayLeave = ctx.roles.includes("hr_head") || ctx.roles.includes("hr_exec");
  if (!mayPay && !mayLeave) redirect("/home");
  const { data: maps } = await lv.from("import_map").select("heading, target").eq("org_id", ctx.org.id).eq("kind", "opening").limit(1000);
  const remembered = Object.fromEntries(((maps ?? []) as { heading: string; target: string }[]).map((m) => [m.heading, m.target]));

  let rows: Row[] = [];
  let names = new Map<number, string>();
  type Pending = { id: number; file: string; rows: number; mine: boolean; at: string };
  let pending: Pending[] = [];
  let isHead = false, codes = new Map<number, string>();
  const { data: list } = await lv.rpc("opening_list", { p_org: ctx.org.id });
  if (list) {
    const l = list as { pending: Pending[]; saved: Row[]; head: boolean };
    rows = l.saved ?? [];
    pending = l.pending ?? [];
    isHead = !!l.head;
    if (rows.length) {
      const { data: emps } = await ctx.db.from("employee").select("id, code, full_name").in("id", rows.map((r) => r.employee_id));
      codes = new Map((emps ?? []).map((e) => [e.id, e.code]));
      names = new Map((emps ?? []).map((e) => [e.id, e.full_name]));
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Starting balances" sub="For organisations that start in the middle of a tax year: income and tax so far, and leave balances">
        <Link href="/employees/import" className={btnGhost}>Add staff from Excel first</Link>
      </PageHeader>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <OpeningClient leaveTypes={(types ?? []) as { code: string; name: string }[]} mayPay={mayPay} mayLeave={mayLeave} remembered={remembered} />
        <div className="space-y-4">
        {pending.length > 0 && (
          <Section title="Waiting for approval" desc="Another HR Head must approve a file before it counts">
            <div className="space-y-2 px-1">
              {pending.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-[13.5px]">
                  <div><span className="text-cx-text">{p.file.replace(/^Opening balances:\s*/, "")}</span> <span className="text-cx-muted">{p.rows} people, {fmtDate(p.at)}</span></div>
                  {isHead && !p.mine ? (
                    <form action={decideOpening} className="flex gap-2">
                      <input type="hidden" name="job" value={p.id} />
                      <button name="decision" value="apply" className={btnPrimary}>Apply</button>
                      <button name="decision" value="reject" className={btnDanger}>Delete</button>
                    </form>
                  ) : <span className="text-cx-muted">{p.mine ? "You imported this: another HR Head must approve it" : "Waiting for the HR Head"}</span>}
                </div>
              ))}
            </div>
          </Section>
        )}
        <Section title="Salary and tax already saved" desc="The latest 50" flush>
          {rows.length ? (
            <Table head={[{ label: "Name" }, { label: "ID no.", hide: true }, { label: "Salary so far", right: true }, { label: "Tax so far", right: true }]}>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className={td}><Who id={r.employee_id} name={names.get(r.employee_id) ?? "Staff member"} small={`First month in Eternity: ${fmtDate(r.as_of)}`} /></td><td className={tdHide}>{codes.get(r.employee_id)}</td>
                  <td className={`${td} text-right tabular-nums`}>{inr(Number(r.ytd_gross) + Number(r.prev_employer_income))}</td>
                  <td className={`${td} text-right tabular-nums`}>{inr(Number(r.ytd_tds) + Number(r.prev_employer_tds))}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>{mayPay ? "Nothing saved yet." : "Only payroll and the HR Head see these figures."}</Empty>}
        </Section>
        </div>
      </div>
    </div>
  );
}
