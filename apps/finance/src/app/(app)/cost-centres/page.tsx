import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST, fyOf, amt } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addCostCentre, toggleCostCentre } from "../ledger-actions";

export const metadata = { title: "Cost centres" };

type CC = { id: number; code: string; name: string; category: string | null; parent_id: number | null; active: boolean };

export default async function CostCentres() {
  const { db, org, canWrite } = await requireBooks();
  const fy = fyOf(todayIST());
  const l = loose(db);
  const [{ data }, { data: sums }] = await Promise.all([
    l.from("cost_centre").select("id, code, name, category, parent_id, active").eq("org_id", org.id).order("code").limit(1000),
    l.rpc("rpt_cost_centre_summary", { p_org: org.id, p_from: fy.start, p_to: todayIST() }),
  ]);
  const list = (data ?? []) as CC[];
  const net = new Map<number, { income: number; expense: number }>((sums ?? []).filter((s: { cost_centre_id: number | null }) => s.cost_centre_id).map((s: { cost_centre_id: number; income: string; expense: string }) => [s.cost_centre_id, { income: Number(s.income), expense: Number(s.expense) }]));
  const name = new Map(list.map((c) => [c.id, c.name]));

  return (
    <div>
      <PageHeader title="Cost centres" sub={`Departments, campuses or projects. Income and expense for ${fy.label} so far.`} />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Section flush>
          {list.length ? (
            <Table head={[{ label: "Cost centre" }, { label: "Category" }, { label: "Income", right: true }, { label: "Expense", right: true }, { label: "" }]}>
              {list.map((c) => (
                <tr key={c.id} className={c.active ? "" : "text-cx-faint"}>
                  <td className={td}><span className="text-cx-text">{c.name}</span> <span className="text-[12px] text-cx-faint">{c.code}</span>{c.parent_id && <div className="text-[12px] text-cx-muted">under {name.get(c.parent_id)}</div>}</td>
                  <td className={td}>{c.category ?? ""}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(net.get(c.id)?.income, true)}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(net.get(c.id)?.expense, true)}</td>
                  <td className={`${td} text-right`}>
                    {canWrite && (
                      <ActionForm action={toggleCostCentre}>
                        <input type="hidden" name="id" value={c.id} /><input type="hidden" name="active" value={c.active ? "0" : "1"} />
                        <Submit className={btnQuiet} pending="...">{c.active ? "Turn off" : "Turn on"}</Submit>
                      </ActionForm>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No cost centres yet. Add one to tag income and expense by department, campus or project.</Empty>}
        </Section>
        {canWrite && (
          <Section title="Add a cost centre">
            <ActionForm action={addCostCentre} reset className="space-y-3">
              <div className="grid grid-cols-[100px_minmax(0,1fr)] gap-3">
                <div><label htmlFor="code" className={labelCls}>Code</label><input id="code" name="code" required maxLength={20} className={`${inputCls} uppercase`} /></div>
                <div><label htmlFor="name" className={labelCls}>Name</label><input id="name" name="name" required maxLength={120} className={inputCls} /></div>
              </div>
              <div><label htmlFor="category" className={labelCls}>Category (optional)</label><input id="category" name="category" maxLength={60} placeholder="Department, Campus, Project" className={inputCls} /></div>
              <div>
                <label htmlFor="parent_id" className={labelCls}>Under (optional)</label>
                <select id="parent_id" name="parent_id" defaultValue="" className={inputCls}>
                  <option value="">Top level</option>
                  {list.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <Submit className={btnPrimary} pending="Adding">Add cost centre</Submit>
            </ActionForm>
          </Section>
        )}
      </div>
    </div>
  );
}
