import Link from "next/link";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST, fyOf, amt } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addCostCategory, setCostCategory } from "../depth-actions";

export const metadata = { title: "Groups of departments" };

type CC = { id: number; code: string; name: string; category_id: number | null; active: boolean };
type Cat = { id: number; name: string };

export default async function CostCategories() {
  const { db, org, canWrite } = await requireBooks();
  const today = todayIST();
  const fy = fyOf(today);
  const l = loose(db);
  const [{ data: cats }, { data: ccs }, { data: sums }] = await Promise.all([
    l.from("cost_category").select("id, name").eq("org_id", org.id).order("name"),
    l.from("cost_centre").select("id, code, name, category_id, active").eq("org_id", org.id).order("code").limit(1000),
    l.rpc("rpt_cost_category_summary", { p_org: org.id, p_from: fy.start, p_to: today, p_fund: null }),
  ]);
  const categories = (cats ?? []) as Cat[];
  const centres = (ccs ?? []) as CC[];
  const tot = new Map<number | null, { income: number; expense: number }>();
  for (const s of (sums ?? []) as { category_id: number | null; income: string; expense: string }[]) {
    const t = tot.get(s.category_id) ?? { income: 0, expense: 0 };
    t.income += Number(s.income); t.expense += Number(s.expense); tot.set(s.category_id, t);
  }
  return (
    <div>
      <PageHeader title="Groups of departments" sub={`Groups of cost centres, such as Academic, Administration or Hostel. Figures are for ${fy.label} so far.`}>
        <Link href={`/reports?r=cat&from=${fy.start}&to=${today}`} className={btnGhost}>Category report</Link>
        <Link href="/cost-centres" className={btnGhost}>Departments</Link>
      </PageHeader>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <Section flush>
            {categories.length ? (
              <Table head={[{ label: "Category" }, { label: "Departments", right: true }, { label: "Income", right: true }, { label: "Expense", right: true }]}>
                {categories.map((c) => (
                  <tr key={c.id}>
                    <td className={td}><Link href={`/reports?r=cat&from=${fy.start}&to=${today}`} className="text-cx-text hover:underline">{c.name}</Link></td>
                    <td className={`${td} text-right tabular-nums`}>{centres.filter((x) => x.category_id === c.id).length}</td>
                    <td className={`${td} text-right tabular-nums`}>{amt(tot.get(c.id)?.income, true)}</td>
                    <td className={`${td} text-right tabular-nums`}>{amt(tot.get(c.id)?.expense, true)}</td>
                  </tr>
                ))}
              </Table>
            ) : <Empty>No categories yet. Add one, then put departments in it.</Empty>}
          </Section>
          <Section title="Which category each department is in" flush>
            {centres.length ? (
              <Table head={[{ label: "Department" }, { label: "Category" }]}>
                {centres.map((c) => (
                  <tr key={c.id} className={c.active ? "" : "text-cx-faint"}>
                    <td className={td}><span className="text-cx-text">{c.name}</span> <span className="text-[12px] text-cx-faint">{c.code}</span></td>
                    <td className={td}>
                      {canWrite ? (
                        <ActionForm action={setCostCategory} className="flex items-center gap-2">
                          <input type="hidden" name="id" value={c.id} />
                          <select name="category_id" aria-label={`Category of ${c.name}`} defaultValue={c.category_id ?? ""} className={`${inputCls} !w-44`}>
                            <option value="">No category</option>{categories.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
                          </select>
                          <Submit className={btnQuiet} pending="...">Save</Submit>
                        </ActionForm>
                      ) : categories.find((k) => k.id === c.category_id)?.name ?? ""}
                    </td>
                  </tr>
                ))}
              </Table>
            ) : <Empty>No departments yet.</Empty>}
          </Section>
        </div>
        {canWrite && (
          <Section title="Add a category">
            <ActionForm action={addCostCategory} reset className="space-y-3">
              <div><label htmlFor="name" className={labelCls}>Name</label><input id="name" name="name" required maxLength={60} className={inputCls} /></div>
              <Submit className={btnPrimary} pending="Adding">Add category</Submit>
            </ActionForm>
          </Section>
        )}
      </div>
    </div>
  );
}
