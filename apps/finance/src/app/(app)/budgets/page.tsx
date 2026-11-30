import Link from "next/link";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST, fyOf, fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, linkCls, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { createBudget, copyBudget } from "./actions";

export const metadata = { title: "Budgets" };
type B = { id: number; fy: string; version: number; name: string; status: string; approved_at: string | null };

export default async function Budgets() {
  const { db, org, canWrite } = await requireBooks();
  const { data } = await loose(db).from("budget").select("id, fy, version, name, status, approved_at").eq("org_id", org.id).order("fy", { ascending: false }).order("version", { ascending: false }).limit(200);
  const list = (data ?? []) as B[];
  return (
    <div>
      <PageHeader title="Budgets" sub="Plan income and spending by account, month, cost centre and fund; compare with what actually happened." />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Section flush>
          {list.length ? (
            <Table head={[{ label: "Budget" }, { label: "Year" }, { label: "Version", right: true }, { label: "Status" }, { label: "" }]}>
              {list.map((b) => (
                <tr key={b.id}>
                  <td className={td}><Link href={`/budgets/${b.id}`} className={linkCls}>{b.name}</Link></td><td className={td}>{b.fy}</td><td className={`${td} text-right tabular-nums`}>{b.version}</td>
                  <td className={td}>{b.status === "approved" ? `In force since ${fmtDate(b.approved_at?.slice(0, 10))}` : b.status === "draft" ? "Draft" : "Replaced"}</td>
                  <td className={`${td} text-right`}>
                    {canWrite && b.status !== "draft" && <ActionForm action={copyBudget}><input type="hidden" name="id" value={b.id} /><Submit className={btnQuiet} pending="...">Make a new version</Submit></ActionForm>}
                  </td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No budgets yet.</Empty>}
        </Section>
        {canWrite && (
          <Section title="New budget">
            <ActionForm action={createBudget} reset className="space-y-3">
              <div><label htmlFor="fy" className={labelCls}>Financial year</label><input id="fy" name="fy" required defaultValue={fyOf(todayIST()).label} pattern="\d{4}-\d{2}" className={inputCls} /></div>
              <div><label htmlFor="name" className={labelCls}>Name</label><input id="name" name="name" required maxLength={120} defaultValue="Annual budget" className={inputCls} /></div>
              <Submit className={btnPrimary} pending="Creating">Create budget</Submit>
            </ActionForm>
          </Section>
        )}
      </div>
    </div>
  );
}
